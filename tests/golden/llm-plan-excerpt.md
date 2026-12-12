# LLM Plan Excerpt

## 1. TaskCategory → Lane 映射

| TaskCategory | Lane   | 说明      |
| ------------ | ------ | ------- |
| `extraction` | **规划** | 信息提取    |
| `planning`   | **规划** | 结构/大纲规划 |

**唯一 Chat 入口**：`LLMService`（替代现有 [services/llm/llmClient.ts](services/llm/llmClient.ts) + [services/llm/modelStrategy.ts](services/llm/modelStrategy.ts)）

## 2. DeepSeek 集成

| 参数            | 值                                         |
| ------------- | ----------------------------------------- |
| Base URL      | `https://api.deepseek.com`                |
| Chat Endpoint | `POST /chat/completions`                  |

```typescript
await fetch('https://api.deepseek.com/chat/completions', {
  method: 'POST',
});
```

---

> 引用块测试

- 列表项一
- 列表项二
