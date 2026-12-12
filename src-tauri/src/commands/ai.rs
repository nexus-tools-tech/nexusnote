use crate::commands::secrets::get_secret_for_account;
use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::ipc::Channel;

static CANCEL_FLAGS: OnceLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = OnceLock::new();

fn cancel_map() -> &'static Mutex<HashMap<String, Arc<AtomicBool>>> {
    CANCEL_FLAGS.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStreamRequest {
    pub stream_id: String,
    pub provider: String,
    pub model: String,
    pub system: Option<String>,
    pub messages: Vec<AiChatMessage>,
    /// Provider keyring account name (e.g. `openai-api-key`).
    pub key_account: Option<String>,
    /// Override base URL for compatible / local providers.
    pub base_url: Option<String>,
    /// Optional generation cap. Anthropic still requires a value (defaults to 8192).
    pub max_tokens: Option<u32>,
    /// Optional sampling temperature.
    pub temperature: Option<f32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStreamEvent {
    pub kind: String,
    pub text: String,
}

fn send_event(channel: &Channel<AiStreamEvent>, kind: &str, text: impl Into<String>) {
    let _ = channel.send(AiStreamEvent {
        kind: kind.to_string(),
        text: text.into(),
    });
}

fn provider_key_account(provider: &str) -> Option<&'static str> {
    match provider {
        "openai" => Some("openai-api-key"),
        "anthropic" => Some("anthropic-api-key"),
        "google" => Some("google-api-key"),
        "xai" => Some("xai-api-key"),
        "cerebras" => Some("cerebras-api-key"),
        "groq" => Some("groq-api-key"),
        "deepseek" => Some("deepseek-api-key"),
        "mistral" => Some("mistral-api-key"),
        "openrouter" => Some("openrouter-api-key"),
        "openai-compatible" => Some("openai-compatible-api-key"),
        _ => None,
    }
}

pub fn resolve_api_key(request: &AiStreamRequest) -> Result<String, String> {
    let account = request
        .key_account
        .as_deref()
        .or_else(|| provider_key_account(&request.provider));

    let Some(account) = account else {
        return Ok(String::new());
    };

    get_secret_for_account(account).ok_or_else(|| {
        tracing::warn!(target: "ai", "API key missing: provider={}", request.provider);
        format!("ai:noApiKey:{}", request.provider)
    })
}

pub struct EndpointConfig {
    pub url: String,
    pub style: ApiStyle,
    pub extra_headers: Vec<(&'static str, &'static str)>,
    pub key_optional: bool,
}

pub enum ApiStyle {
    OpenAiChat,
    AnthropicMessages,
    GoogleGemini,
}

pub fn endpoint_for(request: &AiStreamRequest) -> Result<EndpointConfig, String> {
    let provider = request.provider.as_str();
    let base_override = request.base_url.as_deref().unwrap_or("").trim();

    match provider {
        "openai" => Ok(EndpointConfig {
            url: "https://api.openai.com/v1/chat/completions".to_string(),
            style: ApiStyle::OpenAiChat,
            extra_headers: vec![],
            key_optional: false,
        }),
        "anthropic" => Ok(EndpointConfig {
            url: "https://api.anthropic.com/v1/messages".to_string(),
            style: ApiStyle::AnthropicMessages,
            extra_headers: vec![],
            key_optional: false,
        }),
        "google" => Ok(EndpointConfig {
            url: format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{}:streamGenerateContent",
                request.model
            ),
            style: ApiStyle::GoogleGemini,
            extra_headers: vec![],
            key_optional: false,
        }),
        "deepseek" => Ok(EndpointConfig {
            url: "https://api.deepseek.com/chat/completions".to_string(),
            style: ApiStyle::OpenAiChat,
            extra_headers: vec![],
            key_optional: false,
        }),
        "mistral" => Ok(EndpointConfig {
            url: "https://api.mistral.ai/v1/chat/completions".to_string(),
            style: ApiStyle::OpenAiChat,
            extra_headers: vec![],
            key_optional: false,
        }),
        "groq" => Ok(EndpointConfig {
            url: "https://api.groq.com/openai/v1/chat/completions".to_string(),
            style: ApiStyle::OpenAiChat,
            extra_headers: vec![],
            key_optional: false,
        }),
        "cerebras" => Ok(EndpointConfig {
            url: "https://api.cerebras.ai/v1/chat/completions".to_string(),
            style: ApiStyle::OpenAiChat,
            extra_headers: vec![],
            key_optional: false,
        }),
        "xai" => Ok(EndpointConfig {
            url: "https://api.x.ai/v1/chat/completions".to_string(),
            style: ApiStyle::OpenAiChat,
            extra_headers: vec![],
            key_optional: false,
        }),
        "openrouter" => Ok(EndpointConfig {
            url: "https://openrouter.ai/api/v1/chat/completions".to_string(),
            style: ApiStyle::OpenAiChat,
            extra_headers: vec![
                ("HTTP-Referer", "https://nexusnote.app"),
                ("X-Title", "NexusNote"),
            ],
            key_optional: true,
        }),
        "openai-compatible" => {
            if base_override.is_empty() {
                return Err("ai:noBaseUrl".to_string());
            }
            let base = base_override.trim_end_matches('/');
            let url = if base.ends_with("/chat/completions") {
                base.to_string()
            } else if base.ends_with("/v1") {
                format!("{base}/chat/completions")
            } else {
                format!("{base}/v1/chat/completions")
            };
            Ok(EndpointConfig {
                url,
                style: ApiStyle::OpenAiChat,
                extra_headers: vec![],
                key_optional: true,
            })
        }
        other => {
            tracing::warn!(target: "ai", "Unsupported provider: {}", other);
            Err(format!("ai:unsupportedProvider:{other}"))
        }
    }
}

fn build_openai_body(request: &AiStreamRequest) -> serde_json::Value {
    let mut messages = Vec::new();
    if let Some(system) = &request.system {
        if !system.is_empty() {
            messages.push(serde_json::json!({
                "role": "system",
                "content": system,
            }));
        }
    }
    for m in &request.messages {
        messages.push(serde_json::json!({
            "role": m.role,
            "content": m.content,
        }));
    }
    let mut body = serde_json::json!({
        "model": request.model,
        "messages": messages,
        "stream": true,
    });
    if let Some(max_tokens) = request.max_tokens {
        body["max_tokens"] = serde_json::json!(max_tokens);
    }
    if let Some(temperature) = request.temperature {
        body["temperature"] = serde_json::json!(temperature);
    }
    body
}

fn build_anthropic_body(request: &AiStreamRequest) -> serde_json::Value {
    let messages: Vec<serde_json::Value> = request
        .messages
        .iter()
        .filter(|m| m.role == "user" || m.role == "assistant")
        .map(|m| {
            serde_json::json!({
                "role": m.role,
                "content": m.content,
            })
        })
        .collect();

    let mut body = serde_json::json!({
        "model": request.model,
        "max_tokens": request.max_tokens.unwrap_or(8192),
        "messages": messages,
        "stream": true,
    });
    if let Some(system) = &request.system {
        if !system.is_empty() {
            body["system"] = serde_json::Value::String(system.clone());
        }
    }
    if let Some(temperature) = request.temperature {
        body["temperature"] = serde_json::json!(temperature);
    }
    body
}

fn build_google_body(request: &AiStreamRequest) -> serde_json::Value {
    let mut contents = Vec::new();
    for m in &request.messages {
        let role = if m.role == "assistant" {
            "model"
        } else {
            "user"
        };
        contents.push(serde_json::json!({
            "role": role,
            "parts": [{ "text": m.content }],
        }));
    }
    let mut body = serde_json::json!({ "contents": contents });
    if let Some(system) = &request.system {
        if !system.is_empty() {
            body["systemInstruction"] = serde_json::json!({
                "parts": [{ "text": system }],
            });
        }
    }
    let mut generation = serde_json::Map::new();
    if let Some(max_tokens) = request.max_tokens {
        generation.insert("maxOutputTokens".to_string(), serde_json::json!(max_tokens));
    }
    if let Some(temperature) = request.temperature {
        generation.insert("temperature".to_string(), serde_json::json!(temperature));
    }
    if !generation.is_empty() {
        body["generationConfig"] = serde_json::Value::Object(generation);
    }
    body
}

fn extract_openai_delta(line: &str) -> Option<String> {
    let payload = line.strip_prefix("data:")?.trim();
    if payload == "[DONE]" {
        return None;
    }
    let json: serde_json::Value = serde_json::from_str(payload).ok()?;
    json["choices"][0]["delta"]["content"]
        .as_str()
        .map(|s| s.to_string())
}

fn extract_anthropic_delta(line: &str) -> Option<String> {
    let payload = line.strip_prefix("data:")?.trim();
    let json: serde_json::Value = serde_json::from_str(payload).ok()?;
    if json["type"].as_str()? != "content_block_delta" {
        return None;
    }
    json["delta"]["text"].as_str().map(|s| s.to_string())
}

fn extract_google_delta(line: &str) -> Option<String> {
    let payload = line.strip_prefix("data:")?.trim();
    let json: serde_json::Value = serde_json::from_str(payload).ok()?;
    json["candidates"][0]["content"]["parts"][0]["text"]
        .as_str()
        .map(|s| s.to_string())
}

async fn stream_http(
    request: AiStreamRequest,
    channel: Channel<AiStreamEvent>,
    cancel: Arc<AtomicBool>,
) -> Result<(), String> {
    tracing::info!(
        target: "ai",
        "stream_http start: stream_id={} provider={} model={}",
        request.stream_id,
        request.provider,
        request.model
    );
    let endpoint = endpoint_for(&request)?;
    let api_key = resolve_api_key(&request)?;
    if api_key.is_empty() && !endpoint.key_optional {
        return Err(format!("ai:noApiKey:{}", request.provider));
    }

    let client = reqwest::Client::new();
    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));

    let (body, url) = match endpoint.style {
        ApiStyle::OpenAiChat => (build_openai_body(&request), endpoint.url),
        ApiStyle::AnthropicMessages => {
            headers.insert("anthropic-version", HeaderValue::from_static("2023-06-01"));
            if !api_key.is_empty() {
                headers.insert(
                    "x-api-key",
                    HeaderValue::from_str(&api_key).map_err(|e| e.to_string())?,
                );
            }
            (build_anthropic_body(&request), endpoint.url)
        }
        ApiStyle::GoogleGemini => {
            let mut url = endpoint.url;
            if !api_key.is_empty() {
                let sep = if url.contains('?') { '&' } else { '?' };
                url = format!("{url}{sep}key={api_key}&alt=sse");
            }
            (build_google_body(&request), url)
        }
    };

    if !matches!(
        endpoint.style,
        ApiStyle::GoogleGemini | ApiStyle::AnthropicMessages
    ) {
        if !api_key.is_empty() {
            headers.insert(
                AUTHORIZATION,
                HeaderValue::from_str(&format!("Bearer {api_key}")).map_err(|e| e.to_string())?,
            );
        } else if request.provider == "openrouter" {
            headers.insert(
                AUTHORIZATION,
                HeaderValue::from_static("Bearer sk-or-placeholder"),
            );
        }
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
            tracing::error!(target: "ai", "stream_http network error: stream_id={} err={e}", request.stream_id);
            format!("ai:network: {e}")
        })?;

    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        let snippet: String = text.chars().take(400).collect();
        tracing::warn!(
            target: "ai",
            "stream_http API error: stream_id={} status={} snippet_len={}",
            request.stream_id,
            status,
            snippet.len()
        );
        return Err(format!("ai:apiError:{status}: {snippet}"));
    }

    let mut buffer = String::new();
    let mut byte_stream = response.bytes_stream();

    while let Some(chunk) = byte_stream.next().await {
        if cancel.load(Ordering::Relaxed) {
            tracing::info!(target: "ai", "stream_http cancelled: stream_id={}", request.stream_id);
            break;
        }
        let chunk = chunk.map_err(|e| {
            tracing::error!(target: "ai", "stream_http read error: stream_id={} err={e}", request.stream_id);
            format!("ai:streamRead: {e}")
        })?;
        buffer.push_str(&String::from_utf8_lossy(&chunk));

        while let Some(pos) = buffer.find('\n') {
            let line = buffer[..pos].trim_end_matches('\r').to_string();
            buffer = buffer[pos + 1..].to_string();
            if line.is_empty() {
                continue;
            }

            let delta = match endpoint.style {
                ApiStyle::OpenAiChat => extract_openai_delta(&line),
                ApiStyle::AnthropicMessages => extract_anthropic_delta(&line),
                ApiStyle::GoogleGemini => extract_google_delta(&line),
            };

            if let Some(text) = delta {
                if !text.is_empty() {
                    send_event(&channel, "chunk", text);
                }
            }
        }
    }

    send_event(&channel, "done", "");
    tracing::info!(target: "ai", "stream_http completed: stream_id={}", request.stream_id);
    Ok(())
}

#[tauri::command]
pub async fn ai_stream_chat(
    request: AiStreamRequest,
    on_event: Channel<AiStreamEvent>,
) -> Result<(), String> {
    tracing::info!(
        target: "ai",
        "ai_stream_chat invoked: stream_id={} provider={} model={}",
        request.stream_id,
        request.provider,
        request.model
    );
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut map = cancel_map().lock().map_err(|e| e.to_string())?;
        map.insert(request.stream_id.clone(), Arc::clone(&cancel));
    }

    let result = stream_http(request.clone(), on_event.clone(), cancel).await;

    {
        let mut map = cancel_map().lock().map_err(|e| e.to_string())?;
        map.remove(&request.stream_id);
    }

    if let Err(err) = result {
        tracing::error!(
            target: "ai",
            "ai_stream_chat failed: stream_id={} error={}",
            request.stream_id,
            err
        );
        send_event(&on_event, "error", err.clone());
        return Err(err);
    }
    Ok(())
}

#[tauri::command]
pub fn ai_stream_cancel(stream_id: String) -> Result<(), String> {
    tracing::info!(target: "ai", "ai_stream_cancel: stream_id={}", stream_id);
    let map = cancel_map().lock().map_err(|e| e.to_string())?;
    if let Some(flag) = map.get(&stream_id) {
        flag.store(true, Ordering::Relaxed);
    }
    Ok(())
}
