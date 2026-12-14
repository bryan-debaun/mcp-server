Feature: An MCP client can open a session and see the tools
  POST /mcp is the Streamable HTTP transport. A client sends initialize and
  gets the server's identity and capabilities back; tools/list returns the
  catalog tools the website relies on, and no GitHub tools: those were
  removed (#210), and GitHub work goes through the gh CLI instead.
  Calling a catalog tool needs a database; listing it does not.

  Background:
    Given the server is running with no database configured
    And MCP_API_KEY is "secret-key"

  Scenario: initialize returns the server's identity and capabilities
    When an MCP initialize request is sent with bearer "secret-key"
    Then the response status is 200
    And the JSON-RPC result names the server and its protocol version
    And the result advertises tools

  Scenario: tools/list includes the catalog and review tools and no GitHub tools
    When an MCP tools/list request is sent with bearer "secret-key"
    Then the response status is 200
    And the listed tools include:
      | list-books    |
      | get-book      |
      | list-authors  |
      | list-movies   |
      | list-albums   |
      | get-album     |
      | list-artists  |
      | add-review    |
      | list-reviews  |
      | update-review |
      | delete-review |
    And the listed tools do not include:
      | get-issue          |
      | create-issue       |
      | list-project-items |
