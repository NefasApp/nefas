# nefas-mcp

Hands the [Nefas](https://nefas.app) on this computer to any tool that speaks MCP.

```json
{
  "mcpServers": {
    "nefas": { "command": "npx", "args": ["nefas-mcp"] }
  }
}
```

| Tool | What it does |
|---|---|
| `ask` | Asks the model on this computer |
| `list_folders` | Names the folders you added in Nefas |
| `ask_files` | Asks about one of them, with file and page |
| `make_picture` | Makes a picture on this computer |
| `run_task` | Plans a job. It waits for your yes in the Nefas window |

Nefas has to be running: `npx nefas`. A tool that is connected cannot add folders, change settings, or say yes to a plan.

More at [nefas.app/docs](https://nefas.app/docs). Apache-2.0.
