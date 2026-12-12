# Stress Blocks Test

This fixture contains 50 fenced code blocks and 20 mermaid diagrams to stress-test
the block-level viewport clipping and lazy-loading mechanisms.

## Code Blocks (50)

```typescript
function fibonacci(n: number): number {
  if (n <= 1) return n;
  return fibonacci(n - 1) + fibonacci(n - 2);
}
```

```python
def quicksort(arr):
    if len(arr) <= 1:
        return arr
    pivot = arr[len(arr) // 2]
    left = [x for x in arr if x < pivot]
    middle = [x for x in arr if x == pivot]
    right = [x for x in arr if x > pivot]
    return quicksort(left) + middle + quicksort(right)
```

```javascript
class EventEmitter {
  constructor() {
    this.listeners = new Map();
  }
  on(event, callback) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(callback);
    return () => this.off(event, callback);
  }
  emit(event, ...args) {
    const cbs = this.listeners.get(event);
    if (cbs) cbs.forEach(cb => cb(...args));
  }
  off(event, callback) {
    const cbs = this.listeners.get(event);
    if (cbs) this.listeners.set(event, cbs.filter(c => c !== callback));
  }
}
```

```rust
use std::collections::HashMap;

fn main() {
    let mut map = HashMap::new();
    map.insert("key1", "value1");
    map.insert("key2", "value2");
    println!("{:?}", map);
}
```

```go
package main

import "fmt"

func main() {
    nums := []int{1, 2, 3, 4, 5}
    sum := 0
    for _, n := range nums {
        sum += n
    }
    fmt.Println("Sum:", sum)
}
```

Text paragraph between blocks to create non-trivial content. Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.

```java
public class HelloWorld {
    public static void main(String[] args) {
        System.out.println("Hello, World!");
    }
}
```

```cpp
#include <iostream>
#include <vector>

int main() {
    std::vector<int> vec = {1, 2, 3, 4, 5};
    for (const auto& v : vec) {
        std::cout << v << std::endl;
    }
    return 0;
}
```

```ruby
class Greeter
  def initialize(name)
    @name = name
  end

  def greet
    puts "Hello, #{@name}!"
  end
end

Greeter.new("World").greet
```

```swift
struct ContentView: View {
    @State private var count = 0

    var body: some View {
        VStack {
            Text("Count: \(count)")
            Button("Increment") { count += 1 }
        }
    }
}
```

```kotlin
fun main() {
    val numbers = listOf(1, 2, 3, 4, 5)
    val doubled = numbers.map { it * 2 }
    println(doubled)
}
```

```bash
#!/bin/bash
for file in *.md; do
  if [ -f "$file" ]; then
    echo "Processing $file"
    wc -l "$file"
  fi
done
```

```sql
SELECT u.name, COUNT(o.id) as order_count
FROM users u
LEFT JOIN orders o ON u.id = o.user_id
GROUP BY u.id, u.name
HAVING COUNT(o.id) > 5
ORDER BY order_count DESC;
```

```yaml
server:
  port: 8080
  host: 0.0.0.0
database:
  url: postgresql://localhost/mydb
  pool_size: 10
  timeout: 30
```

```json
{
  "name": "test-project",
  "version": "1.0.0",
  "dependencies": {
    "express": "^4.18.0",
    "typescript": "^5.0.0"
  }
}
```

```css
.container {
  display: flex;
  flex-direction: column;
  align-items: center;
  max-width: 800px;
  margin: 0 auto;
  padding: 2rem;
}

@media (max-width: 640px) {
  .container {
    padding: 1rem;
  }
}
```

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Document</title>
</head>
<body>
  <h1>Hello World</h1>
</body>
</html>
```

```scss
$primary-color: #007bff;
$border-radius: 4px;

.card {
  background: white;
  border-radius: $border-radius;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);

  &__title {
    color: $primary-color;
    font-size: 1.25rem;
  }

  &__body {
    padding: 1rem;
  }
}
```

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production
COPY . .
EXPOSE 3000
CMD ["node", "server.js"]
```

```graphql
query GetUser($id: ID!) {
  user(id: $id) {
    id
    name
    email
    posts {
      id
      title
      createdAt
    }
  }
}
```

Text paragraph to separate block groups. More filler text for realistic document structure. Multiple paragraphs to ensure proper scrolling.

```toml
[package]
name = "my-project"
version = "0.1.0"
edition = "2021"

[dependencies]
serde = { version = "1.0", features = ["derive"] }
tokio = { version = "1.0", features = ["full"] }
```

```lua
local function factorial(n)
  if n <= 1 then
    return 1
  end
  return n * factorial(n - 1)
end

print(factorial(5))
```

```elixir
defmodule Math do
  def fibonacci(0), do: 0
  def fibonacci(1), do: 1
  def fibonacci(n), do: fibonacci(n - 1) + fibonacci(n - 2)
end

IO.puts(Math.fibonacci(10))
```

```haskell
module Main where

quicksort :: Ord a => [a] -> [a]
quicksort [] = []
quicksort (x:xs) =
  let smaller = quicksort [a | a <- xs, a <= x]
      bigger  = quicksort [a | a <- xs, a > x]
  in smaller ++ [x] ++ bigger

main :: IO ()
main = print $ quicksort [3, 1, 4, 1, 5, 9, 2, 6]
```

```clojure
(defn factorial [n]
  (reduce * 1 (range 1 (inc n))))

(println (factorial 5))
```

```scala
object HelloWorld {
  def main(args: Array[String]): Unit = {
    val numbers = List(1, 2, 3, 4, 5)
    val doubled = numbers.map(_ * 2)
    println(doubled)
  }
}
```

```perl
use strict;
use warnings;

my @array = (1..10);
my $sum = 0;
$sum += $_ for @array;
print "Sum: $sum\n";
```

```r
library(tidyverse)

data <- tibble(
  x = rnorm(100),
  y = 2 * x + rnorm(100)
)

model <- lm(y ~ x, data)
summary(model)
```

```php
<?php
function quickSort($arr) {
    if (count($arr) <= 1) return $arr;
    $pivot = $arr[0];
    $left = $right = [];
    for ($i = 1; $i < count($arr); $i++) {
        if ($arr[$i] < $pivot) $left[] = $arr[$i];
        else $right[] = $arr[$i];
    }
    return array_merge(quickSort($left), [$pivot], quickSort($right));
}
```

Text between code block groups for realistic document structure. More filler content here.

```csharp
using System;
using System.Linq;
using System.Collections.Generic;

class Program {
    static void Main() {
        var numbers = new List<int> { 1, 2, 3, 4, 5 };
        var doubled = numbers.Select(n => n * 2);
        Console.WriteLine(string.Join(", ", doubled));
    }
}
```

```dart
void main() {
  final numbers = [1, 2, 3, 4, 5];
  final doubled = numbers.map((n) => n * 2);
  print(doubled.toList());
}
```

```typescript
interface User {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'user';
}

async function fetchUsers(): Promise<User[]> {
  const response = await fetch('/api/users');
  if (!response.ok) throw new Error('Failed to fetch');
  return response.json();
}
```

```python
from dataclasses import dataclass
from typing import Optional

@dataclass
class TreeNode:
    value: int
    left: Optional['TreeNode'] = None
    right: Optional['TreeNode'] = None

def inorder(node: Optional[TreeNode]) -> list[int]:
    if node is None:
        return []
    return inorder(node.left) + [node.value] + inorder(node.right)
```

```rust
#[derive(Debug)]
struct Config {
    host: String,
    port: u16,
    workers: usize,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            host: "127.0.0.1".to_string(),
            port: 8080,
            workers: num_cpus::get(),
        }
    }
}
```

```javascript
const debounce = (fn, delay) => {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
};
```

```go
func mergeSort(arr []int) []int {
    if len(arr) <= 1 {
        return arr
    }
    mid := len(arr) / 2
    left := mergeSort(arr[:mid])
    right := mergeSort(arr[mid:])
    return merge(left, right)
}

func merge(left, right []int) []int {
    result := make([]int, 0, len(left)+len(right))
    i, j := 0, 0
    for i < len(left) && j < len(right) {
        if left[i] < right[j] {
            result = append(result, left[i])
            i++
        } else {
            result = append(result, right[j])
            j++
        }
    }
    result = append(result, left[i:]...)
    result = append(result, right[j:]...)
    return result
}
```

```python
import asyncio
from aiohttp import ClientSession

async def fetch_url(session: ClientSession, url: str) -> str:
    async with session.get(url) as response:
        return await response.text()

async def main():
    urls = ["https://example.com"] * 10
    async with ClientSession() as session:
        tasks = [fetch_url(session, url) for url in urls]
        results = await asyncio.gather(*tasks)
        print(f"Fetched {len(results)} pages")
```

More filler text between blocks. This ensures realistic scrolling behavior during benchmarks.

```sql
WITH RECURSIVE
  tree AS (
    SELECT id, parent_id, name, 0 AS depth
    FROM categories WHERE parent_id IS NULL
    UNION ALL
    SELECT c.id, c.parent_id, c.name, t.depth + 1
    FROM categories c
    JOIN tree t ON c.parent_id = t.id
  )
SELECT * FROM tree ORDER BY depth, name;
```

```java
import java.util.concurrent.*;
import java.util.stream.*;

public class ParallelExample {
    public static void main(String[] args) {
        int sum = IntStream.range(0, 1_000_000)
            .parallel()
            .filter(n -> n % 2 == 0)
            .sum();
        System.out.println("Sum of evens: " + sum);
    }
}
```

```typescript
type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

interface Settings {
  editor: {
    fontSize: number;
    lineHeight: number;
    fontFamily: string;
  };
  theme: {
    colorScheme: string;
    accent: string;
  };
}

type PartialSettings = DeepPartial<Settings>;
```

```rust
use std::sync::Arc;
use tokio::sync::RwLock;

#[derive(Clone)]
struct AppState {
    db: Arc<RwLock<Database>>,
    cache: Arc<RwLock<Cache>>,
}

impl AppState {
    async fn get_user(&self, id: &str) -> Option<User> {
        let cache = self.cache.read().await;
        if let Some(user) = cache.get_user(id) {
            return Some(user);
        }
        drop(cache);
        let db = self.db.read().await;
        db.get_user(id).await
    }
}
```

```python
from contextlib import asynccontextmanager
from typing import AsyncIterator

@asynccontextmanager
async def database_session(db_url: str) -> AsyncIterator[Session]:
    engine = create_async_engine(db_url)
    session = AsyncSession(engine)
    try:
        yield session
        await session.commit()
    except Exception:
        await session.rollback()
        raise
    finally:
        await session.close()
        await engine.dispose()
```

```javascript
const memoize = (fn) => {
  const cache = new Map();
  return (...args) => {
    const key = JSON.stringify(args);
    if (cache.has(key)) return cache.get(key);
    const result = fn(...args);
    cache.set(key, result);
    return result;
  };
};
```

```elixir
defmodule Recursion do
  def flatten([]), do: []
  def flatten([h | t]) when is_list(h), do: flatten(h) ++ flatten(t)
  def flatten([h | t]), do: [h | flatten(t)]
end
```

```go
type Handler func(ctx context.Context, req *Request) (*Response, error)

type Middleware func(Handler) Handler

func LoggerMiddleware(next Handler) Handler {
    return func(ctx context.Context, req *Request) (*Response, error) {
        log.Printf("Request: %s %s", req.Method, req.Path)
        start := time.Now()
        resp, err := next(ctx, req)
        log.Printf("Completed in %v", time.Since(start))
        return resp, err
    }
}
```

```kotlin
sealed class Result<T> {
    data class Success<T>(val data: T) : Result<T>()
    data class Error<T>(val message: String, val exception: Throwable? = null) : Result<T>()
}

fun <T> Result<T>.onSuccess(action: (T) -> Unit): Result<T> {
    if (this is Result.Success) action(data)
    return this
}
```

```scala
trait Monad[F[_]] {
  def pure[A](a: A): F[A]
  def flatMap[A, B](fa: F[A])(f: A => F[B]): F[B]
  def map[A, B](fa: F[A])(f: A => B): F[B] = flatMap(fa)(a => pure(f(a)))
}
```

```swift
protocol DataSource {
    associatedtype Item
    func fetch() async throws -> [Item]
}

class RemoteDataSource<Item: Decodable>: DataSource {
    let url: URL
    let decoder: JSONDecoder

    init(url: URL) {
        self.url = url
        self.decoder = JSONDecoder()
    }

    func fetch() async throws -> [Item] {
        let (data, _) = try await URLSession.shared.data(from: url)
        return try decoder.decode([Item].self, from: data)
    }
}
```

```ruby
module Observable
  def observers
    @observers ||= []
  end

  def add_observer(observer)
    observers << observer
  end

  def notify_observers(*args)
    observers.each { |obs| obs.update(*args) }
  end
end
```

```haskell
import Data.Maybe (fromMaybe)
import Data.List (foldl')

lookupDefault :: Eq k => v -> k -> [(k, v)] -> v
lookupDefault def key = fromMaybe def . lookup key

freqMap :: Ord a => [a] -> [(a, Int)]
freqMap = foldl' (\acc x -> insertWith (+) x 1 acc) []
```

```lua
local function create_cache(size)
  local cache = {}
  local keys = {}
  return {
    get = function(key) return cache[key] end,
    set = function(key, value)
      if #keys >= size then
        local oldest = table.remove(keys, 1)
        cache[oldest] = nil
      end
      table.insert(keys, key)
      cache[key] = value
    end
  }
end
```

```clojure
(defn prime-sieve [n]
  (let [sieve (boolean-array (inc n) true)]
    (aset sieve 0 false)
    (aset sieve 1 false)
    (doseq [i (range 2 (inc (Math/sqrt n)))]
      (when (aget sieve i)
        (doseq [j (range (* i i) (inc n) i)]
          (aset sieve j false))))
    (->> (range 2 (inc n))
         (filter #(aget sieve %))
         (vec))))
```

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: app-config
data:
  NODE_ENV: production
  LOG_LEVEL: info
  DATABASE_URL: postgresql://postgres:password@localhost:5432/app
  REDIS_URL: redis://localhost:6379
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: app-server
spec:
  replicas: 3
  selector:
    matchLabels:
      app: server
  template:
    metadata:
      labels:
        app: server
    spec:
      containers:
      - name: server
        image: myapp:latest
        ports:
        - containerPort: 8080
```

```bash
#!/usr/bin/env bash
set -euo pipefail

cleanup() {
    echo "Cleaning up..."
    rm -rf /tmp/build-*
}

trap cleanup EXIT ERR

build() {
    local target=$1
    echo "Building $target..."
    go build -o "bin/$target" "./cmd/$target"
    echo "Done: $target"
}
```

```dockerfile
FROM rust:1.75-slim AS builder
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo "fn main() {}" > src/main.rs
RUN cargo build --release 2>/dev/null || true
COPY src/ src/
RUN cargo build --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/target/release/myapp /usr/local/bin/
EXPOSE 8080
CMD ["myapp"]
```

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "Product",
  "type": "object",
  "required": ["id", "name", "price"],
  "properties": {
    "id": { "type": "string", "format": "uuid" },
    "name": { "type": "string", "minLength": 1, "maxLength": 100 },
    "price": { "type": "number", "minimum": 0 },
    "tags": { "type": "array", "items": { "type": "string" } },
    "metadata": { "type": "object" }
  }
}
```

```graphql
mutation CreatePost($input: PostInput!) {
  createPost(input: $input) {
    id
    title
    body
    author {
      id
      name
    }
    createdAt
  }
}
```

```toml
[build-system]
requires = ["setuptools>=61.0", "wheel"]
build-backend = "setuptools.build_meta"

[project]
name = "mypackage"
version = "0.1.0"
description = "My awesome package"
requires-python = ">=3.9"
dependencies = [
    "requests>=2.28",
    "click>=8.1",
]
```

```php
<?php
declare(strict_types=1);

namespace App\Service;

use App\Repository\UserRepository;
use Psr\Log\LoggerInterface;

class UserService
{
    public function __construct(
        private UserRepository $repository,
        private LoggerInterface $logger,
    ) {}

    public function promoteToAdmin(int $userId): bool
    {
        $user = $this->repository->find($userId);
        if (!$user) {
            $this->logger->warning('User not found', ['id' => $userId]);
            return false;
        }
        $user->setRole('admin');
        $this->repository->save($user);
        $this->logger->info('User promoted to admin', ['id' => $userId]);
        return true;
    }
}
```

```csharp
public record Order(
    string Id,
    string CustomerId,
    DateTime CreatedAt,
    IReadOnlyList<OrderItem> Items
);

public record OrderItem(
    string ProductId,
    int Quantity,
    decimal UnitPrice
);

public class OrderService
{
    private readonly IOrderRepository _repository;

    public async Task<Order> CreateOrderAsync(
        string customerId,
        IEnumerable<OrderItem> items)
    {
        var order = new Order(
            Guid.NewGuid().ToString(),
            customerId,
            DateTime.UtcNow,
            items.ToList()
        );
        await _repository.SaveAsync(order);
        return order;
    }
}
```

```dart
import 'dart:convert';
import 'package:http/http.dart' as http;

class ApiClient {
  final String baseUrl;
  final http.Client client;

  ApiClient(this.baseUrl, {http.Client? client})
      : client = client ?? http.Client();

  Future<Map<String, dynamic>> get(String path) async {
    final response = await client.get(Uri.parse('$baseUrl$path'));
    if (response.statusCode != 200) {
      throw ApiException(response.statusCode, response.body);
    }
    return jsonDecode(response.body);
  }
}
```

```r
library(ggplot2)
library(dplyr)

plot_correlation <- function(data, x_var, y_var) {
  data %>%
    ggplot(aes(x = {{ x_var }}, y = {{ y_var }})) +
    geom_point(alpha = 0.5) +
    geom_smooth(method = "lm", se = TRUE) +
    theme_minimal() +
    labs(
      title = paste(deparse(substitute(x_var)), "vs", deparse(substitute(y_var))),
      x = deparse(substitute(x_var)),
      y = deparse(substitute(y_var))
    )
}
```

## Mermaid Diagrams (20)

```mermaid
flowchart TD
  A[Start] --> B{Is it working?}
  B -->|Yes| C[Great!]
  B -->|No| D[Debug]
  D --> B
```

The text between diagrams to simulate realistic mixed-content documents.

```mermaid
sequenceDiagram
  participant User
  participant App
  participant API
  participant DB

  User->>App: Submit Form
  App->>API: POST /api/submit
  API->>DB: INSERT record
  DB-->>API: success
  API-->>App: 201 Created
  App-->>User: Show Success
```

```mermaid
classDiagram
  class Animal {
    +String name
    +int age
    +makeSound() String
  }
  class Dog {
    +String breed
    +fetch() void
  }
  class Cat {
    +String color
    +purr() void
  }
  Animal <|-- Dog
  Animal <|-- Cat
```

```mermaid
flowchart LR
  subgraph Frontend
    A[React App]
    B[State Store]
  end
  subgraph Backend
    C[API Gateway]
    D[Microservices]
    E[Database]
  end
  A --> C
  C --> D
  D --> E
```

```mermaid
gantt
  title Project Timeline
  dateFormat YYYY-MM-DD
  section Planning
  Requirements       :a1, 2024-01-01, 14d
  Design             :a2, after a1, 10d
  section Development
  Frontend           :b1, after a2, 20d
  Backend            :b2, after a2, 25d
  Testing            :b3, after b1, 10d
  section Launch
  Deployment         :c1, after b3, 3d
```

Additional paragraph between diagrams for realistic document structure.

```mermaid
flowchart TD
  subgraph User Input
    UI[User Interface]
    VAL[Validation]
  end
  subgraph Processing
    SVC[Service Layer]
    CACHE[Cache]
  end
  subgraph Storage
    DB[(Database)]
    FS[File System]
  end
  UI --> VAL
  VAL --> SVC
  SVC --> CACHE
  SVC --> DB
  SVC --> FS
```

```mermaid
sequenceDiagram
  participant Client
  participant LB[Load Balancer]
  participant S1[Server 1]
  participant S2[Server 2]
  participant DB[(Database)]

  Client->>LB: Request
  LB->>S1: Forward
  S1->>DB: Query
  DB-->>S1: Results
  S1-->>LB: Response
  LB-->>Client: Response
  Note over S1,S2: Health check every 5s
```

```mermaid
flowchart LR
  A[Raw Data] --> B[Preprocessing]
  B --> C[Feature Extraction]
  C --> D{Model}
  D --> E[Training]
  D --> F[Inference]
  E --> G[Evaluation]
  G -->|Improve| D
  F --> H[Predictions]
```

```mermaid
classDiagram
  class User {
    -int id
    -String name
    -String email
    +getProfile() Profile
    +updateSettings() void
  }
  class Profile {
    -String bio
    -String avatar
    -String location
  }
  class Settings {
    -bool notifications
    -String theme
    -String language
  }
  User "1" --> "1" Profile
  User "1" --> "1" Settings
```

```mermaid
flowchart TD
  A[Write Code] --> B{Passes Tests?}
  B -->|Yes| C[Code Review]
  B -->|No| D[Fix Issues]
  D --> B
  C --> E{Approved?}
  E -->|Yes| F[Merge]
  E -->|No| G[Address Feedback]
  G --> C
  F --> H[Deploy]
```

More text between diagram sections. Content to ensure realistic scrolling behavior during performance testing.

```mermaid
gantt
  title Sprint Timeline
  dateFormat YYYY-MM-DD
  section Sprint 1
  Feature A    :2024-01-01, 5d
  Feature B    :3d
  Bugs         :2d
  section Sprint 2
  Feature C    :5d
  Feature D    :3d
  Testing      :2d
```

```mermaid
flowchart LR
  A[Git Push] --> B[CI Pipeline]
  B --> C[Lint]
  B --> D[Test]
  B --> E[Build]
  C --> F{All Green?}
  D --> F
  E --> F
  F -->|Yes| G[Deploy to Staging]
  F -->|No| H[Fix & Push Again]
  G --> I[E2E Tests]
  I --> J[Deploy to Production]
```

```mermaid
sequenceDiagram
  participant Mobile
  participant CDN
  participant API
  participant Queue
  participant Worker

  Mobile->>CDN: Upload Image
  CDN-->>Mobile: URL
  Mobile->>API: POST /process
  API->>Queue: Enqueue Job
  Queue-->>API: Accepted
  API-->>Mobile: 202 Accepted
  Worker->>Queue: Poll
  Queue-->>Worker: Job
  Worker->>Worker: Process Image
```

```mermaid
flowchart TD
  subgraph Input Layer
    I1[Image Input]
    I2[Text Input]
  end
  subgraph Encoder
    E1[CNN Encoder]
    E2[Transformer]
  end
  subgraph Fusion
    F[Cross-Attention]
  end
  subgraph Output
    O1[Classification]
    O2[Generation]
  end
  I1 --> E1
  I2 --> E2
  E1 --> F
  E2 --> F
  F --> O1
  F --> O2
```

```mermaid
classDiagram
  class Repository {
    +findAll() List
    +findById(id) T
    +save(entity) T
    +delete(id) void
  }
  class UserRepository {
    +findByEmail(email) User
    +findActiveUsers() List
  }
  class PostRepository {
    +findByAuthor(authorId) List
    +search(query) List
  }
  Repository <|-- UserRepository
  Repository <|-- PostRepository
```

Additional text separating diagrams for realistic document structure. Lorem ipsum dolor sit amet.

```mermaid
gantt
  title Release Schedule
  dateFormat YYYY-MM-DD
  section Phase 1
  Core Feature    :2024-01-01, 10d
  Testing         :5d
  section Phase 2
  Advanced        :after Phase 1, 15d
  Polish          :5d
  section Phase 3
  Launch Prep     :10d
  Launch          :2024-02-15, 1d
```

```mermaid
flowchart LR
  A[User Request] --> B{Rate Limit}
  B -->|OK| C[Auth Check]
  B -->|Exceeded| D[429 Too Many]
  C -->|Valid| E[Process]
  C -->|Invalid| F[401 Unauthorized]
  E --> G[Log]
  G --> H[Response]
```

```mermaid
sequenceDiagram
  participant Browser
  participant SW[Service Worker]
  participant Cache
  participant Network

  Browser->>SW: Fetch Request
  SW->>Cache: Lookup
  alt Cache Hit
    Cache-->>SW: Cached Response
    SW-->>Browser: Return Cached
  else Cache Miss
    SW->>Network: Fetch
    Network-->>SW: Network Response
    SW->>Cache: Store
    SW-->>Browser: Return
  end
```

```mermaid
flowchart TD
  subgraph Monitoring
    M1[Metrics Collection]
    M2[Log Aggregation]
    M3[Alerting]
  end
  subgraph Analysis
    A1[Dashboard]
    A2[Anomaly Detection]
  end
  subgraph Response
    R1[Auto-Scaling]
    R2[Rollback]
    R3[Notify On-Call]
  end
  M1 --> A1
  M2 --> A1
  M1 --> A2
  A2 --> M3
  M3 --> R1
  M3 --> R2
  M3 --> R3
```

```mermaid
gantt
  title Documentation Plan
  dateFormat YYYY-MM-DD
  section API Docs
  REST API    :2024-01-01, 7d
  GraphQL     :5d
  section Guides
  Quickstart  :5d
  Tutorial    :10d
  section Review
  Peer Review :5d
  Publishing  :2d
```

```mermaid
flowchart LR
  A[Container] --> B[Orchestrator]
  B --> C{Health Check}
  C -->|Healthy| D[Service Mesh]
  C -->|Unhealthy| E[Restart]
  D --> F[Load Balance]
  F --> G[Other Services]
```

This concludes the stress test fixture with 50 code blocks and 20 mermaid diagrams.
