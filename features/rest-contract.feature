Feature: The server publishes the REST contract it was reviewed against
  bryandebaun.dev and the published @bryandebaun/mcp-client are built from the
  committed openapi/openapi.json (#203, #205). The running server serves that
  same document at /docs/swagger.json, so what a client was generated from
  and what the server says it does cannot drift apart.

  Background:
    Given the server is running with no database configured
    And MCP_API_KEY is "secret-key"

  Scenario: The served spec is the committed spec
    When GET /docs/swagger.json is requested with bearer "secret-key"
    Then the response status is 200
    And the body is the committed OpenAPI spec

  Scenario: The spec sits behind the same gate as the API it describes
    When GET /docs/swagger.json is requested with no credentials
    Then the response status is 401
