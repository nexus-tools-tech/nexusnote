//! Agent-mode LLM streaming with tool call support for cloud providers.

use crate::commands::ai::{endpoint_for, resolve_api_key, AiStreamRequest, ApiStyle};
use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::ipc::Channel;

static AGENT_CANCEL_FLAGS: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();

fn agent_cancel_map() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    AGENT_CANCEL_FLAGS.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAgentStreamRequest {
    pub stream_id: String,
    pub provider: String,
    pub model: String,
    pub system: Option<String>,
    pub messages: Vec<Value>,
    pub tools: Option<Vec<Value>>,
    pub tool_choice: Option<Value>,
    pub key_account: Option<String>,
    pub base_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAgentStreamEvent {
    pub kind: String,
    pub text: String,
}

fn send_agent_event(channel: &Channel<AiAgentStreamEvent>, kind: &str, text: impl Into<String>) {
    let _ = channel.send(AiAgentStreamEvent {
        kind: kind.to_string(),
        text: text.into(),
    });
}

fn build_openai_agent_body(request: &AiAgentStreamRequest) -> Value {
    let mut messages = request.messages.clone();
    if let Some(system) = &request.system {
        if !system.is_empty() {
            messages.insert(0, json!({ "role": "system", "content": system }));
        }
    }
    let mut body = json!({
        "model": request.model,
        "messages": messages,
        "stream": true,
    });
    if let Some(tools) = &request.tools {
        body["tools"] = Value::Array(tools.clone());
    }
    if let Some(tc) = &request.tool_choice {
        body["tool_choice"] = tc.clone();
    }
    body
}

fn build_anthropic_agent_body(request: &AiAgentStreamRequest) -> Value {
    let mut body = json!({
        "model": request.model,
        "max_tokens": 8192,
        "messages": request.messages,
        "stream": true,
    });
    if let Some(system) = &request.system {
        if !system.is_empty() {
            body["system"] = Value::String(system.clone());
        }
    }
    if let Some(tools) = &request.tools {
        let anthropic_tools: Vec<Value> = tools
            .iter()
            .filter_map(|t| {
                let name = t.get("function")?.get("name")?.as_str()?;
                let desc = t
                    .get("function")?
                    .get("description")
                    .and_then(|d| d.as_str())
                    .unwrap_or("");
                let schema = t
                    .get("function")?
                    .get("parameters")
                    .cloned()
                    .unwrap_or(json!({ "type": "object", "properties": {} }));
                Some(json!({
                    "name": name,
                    "description": desc,
                    "input_schema": schema,
                }))
            })
            .collect();
        body["tools"] = Value::Array(anthropic_tools);
    }
    body
}

fn build_google_agent_body(request: &AiAgentStreamRequest) -> Value {
    let mut body = json!({ "contents": request.messages });
    if let Some(system) = &request.system {
        if !system.is_empty() {
            body["systemInstruction"] = json!({ "parts": [{ "text": system }] });
        }
    }
    if let Some(tools) = &request.tools {
        let decls: Vec<Value> = tools
            .iter()
            .filter_map(|t| {
                let name = t.get("function")?.get("name")?.as_str()?;
                let desc = t
                    .get("function")?
                    .get("description")
                    .and_then(|d| d.as_str())
                    .unwrap_or("");
                let params = t.get("function")?.get("parameters").cloned();
                Some(json!({
                    "name": name,
                    "description": desc,
                    "parameters": params,
                }))
            })
            .collect();
        body["tools"] = json!([{ "functionDeclarations": decls }]);
    }
    body
}

struct OpenAiToolCall {
    id: Option<String>,
    name: String,
    started: bool,
}

struct OpenAiStreamParser {
    calls: HashMap<u64, OpenAiToolCall>,
}

impl OpenAiStreamParser {
    fn new() -> Self {
        Self {
            calls: HashMap::new(),
        }
    }

    fn process_line(&mut self, line: &str, channel: &Channel<AiAgentStreamEvent>) {
        let payload = match line.strip_prefix("data:").map(str::trim) {
            Some(p) if p != "[DONE]" => p,
            _ => return,
        };
        let parsed: Value = match serde_json::from_str(payload) {
            Ok(v) => v,
            Err(_) => return,
        };

        if let Some(reason) = parsed["choices"][0]["finish_reason"].as_str() {
            if !reason.is_empty() && reason != "null" {
                if reason == "tool_calls" {
                    self.flush_tool_calls(channel);
                }
                send_agent_event(channel, "finish", reason.to_string());
            }
        }

        if let Some(content) = parsed["choices"][0]["delta"]["content"].as_str() {
            if !content.is_empty() {
                send_agent_event(channel, "chunk", content);
            }
        }

        if let Some(calls) = parsed["choices"][0]["delta"]["tool_calls"].as_array() {
            for call in calls {
                let index = call["index"].as_u64().unwrap_or(0);
                let entry = self.calls.entry(index).or_insert(OpenAiToolCall {
                    id: None,
                    name: String::new(),
                    started: false,
                });

                if let Some(id) = call["id"].as_str() {
                    if !id.is_empty() {
                        entry.id = Some(id.to_string());
                    }
                }
                if let Some(name) = call["function"]["name"].as_str() {
                    if !name.is_empty() {
                        entry.name = name.to_string();
                    }
                }

                if !entry.started {
                    if let (Some(id), true) = (&entry.id, !entry.name.is_empty()) {
                        send_agent_event(
                            channel,
                            "tool_call_start",
                            json!({ "id": id, "name": &entry.name }).to_string(),
                        );
                        entry.started = true;
                    }
                }

                if let Some(args) = call["function"]["arguments"].as_str() {
                    if !args.is_empty() {
                        send_agent_event(channel, "tool_call_delta", args.to_string());
                    }
                }
            }
        }
    }

    fn flush_tool_calls(&mut self, channel: &Channel<AiAgentStreamEvent>) {
        let mut indices: Vec<u64> = self.calls.keys().copied().collect();
        indices.sort_unstable();
        for index in indices {
            if let Some(entry) = self.calls.remove(&index) {
                if entry.started || entry.id.is_some() {
                    send_agent_event(channel, "tool_call_end", "{}");
                }
            }
        }
    }
}

fn process_openai_agent_line(parser: &mut OpenAiStreamParser, line: &str, channel: &Channel<AiAgentStreamEvent>) {
    parser.process_line(line, channel);
}

fn process_anthropic_agent_line(line: &str, channel: &Channel<AiAgentStreamEvent>) {
    let payload = match line.strip_prefix("data:").map(str::trim) {
        Some(p) => p,
        None => return,
    };
    let parsed: Value = match serde_json::from_str(payload) {
        Ok(v) => v,
        Err(_) => return,
    };

    match parsed["type"].as_str() {
        Some("content_block_delta") => {
            if let Some(text) = parsed["delta"]["text"].as_str() {
                send_agent_event(channel, "chunk", text);
            }
            if let Some(partial) = parsed["delta"]["partial_json"].as_str() {
                send_agent_event(channel, "tool_call_delta", partial);
            }
        }
        Some("content_block_start") => {
            if parsed["content_block"]["type"].as_str() == Some("tool_use") {
                let name = parsed["content_block"]["name"].as_str().unwrap_or("");
                let id = parsed["content_block"]["id"].as_str().unwrap_or("");
                send_agent_event(
                    channel,
                    "tool_call_start",
                    json!({ "id": id, "name": name }).to_string(),
                );
            }
        }
        Some("message_delta") => {
            if let Some(reason) = parsed["delta"]["stop_reason"].as_str() {
                send_agent_event(channel, "finish", reason.to_string());
            }
        }
        Some("content_block_stop") => {
            send_agent_event(channel, "tool_call_end", "{}");
        }
        _ => {}
    }
}

fn process_google_agent_line(line: &str, channel: &Channel<AiAgentStreamEvent>) {
    let payload = match line.strip_prefix("data:").map(str::trim) {
        Some(p) => p,
        None => return,
    };
    let parsed: Value = match serde_json::from_str(payload) {
        Ok(v) => v,
        Err(_) => return,
    };

    if let Some(parts) = parsed["candidates"][0]["content"]["parts"].as_array() {
        for part in parts {
            if let Some(text) = part["text"].as_str() {
                send_agent_event(channel, "chunk", text);
            }
            if let Some(fc) = part.get("functionCall") {
                send_agent_event(
                    channel,
                    "tool_call_start",
                    json!({ "name": fc["name"], "args": fc["args"] }).to_string(),
                );
                send_agent_event(channel, "tool_call_end", fc.to_string());
            }
        }
    }
    if parsed["candidates"][0]["finishReason"].is_string() {
        send_agent_event(
            channel,
            "finish",
            parsed["candidates"][0]["finishReason"]
                .as_str()
                .unwrap_or("")
                .to_string(),
        );
    }
}

async fn stream_agent_http(
    request: AiAgentStreamRequest,
    channel: Channel<AiAgentStreamEvent>,
    cancel: Arc<AtomicBool>,
) -> Result<(), String> {
    tracing::info!(
        target: "ai",
        "stream_agent_http start: stream_id={} provider={} model={}",
        request.stream_id,
        request.provider,
        request.model
    );
    let stream_req = AiStreamRequest {
        stream_id: request.stream_id.clone(),
        provider: request.provider.clone(),
        model: request.model.clone(),
        system: request.system.clone(),
        messages: vec![],
        key_account: request.key_account.clone(),
        base_url: request.base_url.clone(),
        max_tokens: None,
        temperature: None,
    };
    let endpoint = endpoint_for(&stream_req)?;
    let api_key = resolve_api_key(&stream_req)?;
    if api_key.is_empty() && !endpoint.key_optional {
        return Err(format!("ai:noApiKey:{}", request.provider));
    }

    let client = reqwest::Client::new();
    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));

    let (body, url) = match endpoint.style {
        ApiStyle::OpenAiChat => (build_openai_agent_body(&request), endpoint.url),
        ApiStyle::AnthropicMessages => {
            headers.insert("anthropic-version", HeaderValue::from_static("2023-06-01"));
            if !api_key.is_empty() {
                headers.insert(
                    "x-api-key",
                    HeaderValue::from_str(&api_key).map_err(|e| e.to_string())?,
                );
            }
            (build_anthropic_agent_body(&request), endpoint.url)
        }
        ApiStyle::GoogleGemini => {
            let mut url = endpoint.url;
            if !api_key.is_empty() {
                let sep = if url.contains('?') { '&' } else { '?' };
                url = format!("{url}{sep}key={api_key}&alt=sse");
            }
            (build_google_agent_body(&request), url)
        }
    };

    if !matches!(
        endpoint.style,
        ApiStyle::GoogleGemini | ApiStyle::AnthropicMessages
    ) && !api_key.is_empty()
    {
        headers.insert(
            AUTHORIZATION,
            HeaderValue::from_str(&format!("Bearer {api_key}")).map_err(|e| e.to_string())?,
        );
    }

    for (name, value) in endpoint.extra_headers {
        headers.insert(
            name,
            HeaderValue::from_str(value).map_err(|e| e.to_string())?,
        );
    }

    let response = client
        .post(&url)
        .headers(headers)
        .json(&body)
        .send()
        .await
        .map_err(|e| {
            tracing::error!(target: "ai", "stream_agent_http network error: stream_id={} err={e}", request.stream_id);
            format!("ai:network: {e}")
        })?;

    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        let snippet: String = text.chars().take(400).collect();
        tracing::warn!(
            target: "ai",
            "stream_agent_http API error: stream_id={} status={}",
            request.stream_id,
            status
        );
        return Err(format!("ai:apiError:{status}: {snippet}"));
    }

    let mut buffer = String::new();
    let mut byte_stream = response.bytes_stream();
    let mut openai_parser = OpenAiStreamParser::new();

    while let Some(chunk) = byte_stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            tracing::info!(target: "ai", "stream_agent_http cancelled: stream_id={}", request.stream_id);
            break;
        }
        let chunk = chunk.map_err(|e| {
            tracing::error!(target: "ai", "stream_agent_http read error: stream_id={} err={e}", request.stream_id);
            format!("ai:streamRead: {e}")
        })?;
        buffer.push_str(&String::from_utf8_lossy(&chunk));

        while let Some(pos) = buffer.find('\n') {
            let line = buffer[..pos].trim_end_matches('\r').to_string();
            buffer = buffer[pos + 1..].to_string();
            if line.is_empty() {
                continue;
            }

            match endpoint.style {
                ApiStyle::OpenAiChat => process_openai_agent_line(&mut openai_parser, &line, &channel),
                ApiStyle::AnthropicMessages => process_anthropic_agent_line(&line, &channel),
                ApiStyle::GoogleGemini => process_google_agent_line(&line, &channel),
            }
        }
    }

    if matches!(endpoint.style, ApiStyle::OpenAiChat) {
        openai_parser.flush_tool_calls(&channel);
        tracing::debug!(
            target: "ai",
            "stream_agent_http tool calls flushed: stream_id={}",
            request.stream_id
        );
    }

    send_agent_event(&channel, "done", "");
    tracing::info!(target: "ai", "stream_agent_http completed: stream_id={}", request.stream_id);
    Ok(())
}

#[tauri::command]
pub async fn ai_agent_chat(
    request: AiAgentStreamRequest,
    on_event: Channel<AiAgentStreamEvent>,
) -> Result<(), String> {
    tracing::info!(
        target: "ai",
        "ai_agent_chat invoked: stream_id={} provider={} model={}",
        request.stream_id,
        request.provider,
        request.model
    );
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut map = agent_cancel_map().lock().map_err(|e| e.to_string())?;
        map.insert(request.stream_id.clone(), Arc::clone(&cancel));
    }

    let result = stream_agent_http(request.clone(), on_event.clone(), cancel).await;

    {
        let mut map = agent_cancel_map().lock().map_err(|e| e.to_string())?;
        map.remove(&request.stream_id);
    }

    if let Err(err) = result {
        tracing::error!(
            target: "ai",
            "ai_agent_chat failed: stream_id={} error={}",
            request.stream_id,
            err
        );
        send_agent_event(&on_event, "error", err.clone());
        return Err(err);
    }
    Ok(())
}

#[tauri::command]
pub fn ai_agent_cancel(stream_id: String) -> Result<(), String> {
    tracing::info!(target: "ai", "ai_agent_cancel: stream_id={}", stream_id);
    let map = agent_cancel_map().lock().map_err(|e| e.to_string())?;
    if let Some(flag) = map.get(&stream_id) {
        flag.store(true, Ordering::Relaxed);
    }
    Ok(())
}
