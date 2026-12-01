# opencode on your repos

How to set up opencode with Workshop and teach it your repos, so it remembers them in every session. The same steps are in Workshop: Chat, **How to use it on your repos** on New chat (`#/chat/guide`), and Get started's **Set up opencode for your repos**. The in-app copy lives in `shared/opencode-guide.js`; change both together.

opencode forgets everything between sessions. It only knows what is in files it loads every time, so each kind of context has a place. Workshop shows and edits all of them in **Settings, Knowledge, opencode context**, so you never hand-edit these files:

| What | Where |
| --- | --- |
| One repo's facts (build, test, conventions) | `~/work/<repo>/AGENTS.md` |
| How your repos fit together | `~/work/AGENTS.md` (Workshop writes it) |
| Rules you teach as you go | `/memory` |
| Your preferences | `~/.config/eng-agents/personal/AGENTS.md` (private) |
| Company rules | `~/.config/eng-agents/overlay/AGENTS.md` (work computer only) |
| Keys | Environment variables, as `{env:NAME}` (work computer only) |

`~` is your home folder (`C:\Users\<you>` on Windows).

## 1. Install opencode and Tandem

One command installs opencode, Tandem (the [eng-agents](https://github.com/adavidson21/eng-agents) coding agents), Node, git and PowerShell 7 when missing, then connects them to Workshop with `~/work` as the workspace. No admin rights.

| | Windows (PowerShell) | Mac or Linux (Terminal) |
| --- | --- | --- |
| Personal computer | `irm https://workshop.alexisdavidson.org/install.ps1 \| iex` | `curl -fsSL https://workshop.alexisdavidson.org/install.sh \| bash` |
| Work computer (only if your company allows a coding agent) | `$env:WORKSHOP_DISPATCH='1'; irm https://workshop.alexisdavidson.org/install-work.ps1 \| iex` | `curl -fsSL https://workshop.alexisdavidson.org/install-work.sh \| WORKSHOP_DISPATCH=1 bash` |

Running it again updates everything and keeps your settings. It also creates your private preferences file (step 7) and restarts opencode's background service so it loads Tandem's agents.

## 2. Connect a model

**Your own key** (Anthropic, OpenAI, DeepSeek and others): in a new terminal window run `opencode auth login`, pick the provider and paste the key. It stays in opencode on this computer.

**Your company's model** (for example a company DeepSeek endpoint), on the work computer only. Add a provider to `~/.config/opencode/opencode.json` (Tandem's install keeps provider and model settings). The key is read from an environment variable, so it is never in a file:

```json
{
  "provider": {
    "company": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "Company AI",
      "options": {
        "baseURL": "https://your-company-endpoint/v1",
        "apiKey": "{env:COMPANY_AI_KEY}"
      },
      "models": {
        "deepseek-chat": { "name": "DeepSeek", "limit": { "context": 65536, "output": 8192 } }
      }
    }
  },
  "model": "company/deepseek-chat"
}
```

Then save the key in that variable and restart opencode:

- Windows: `workshop pat COMPANY_AI_KEY` (paste it when asked; it does not show), then `workshop restart --opencode`.
- Mac: add `export COMPANY_AI_KEY='...'` to `~/.zshrc`, open a new Terminal, then `workshop restart --opencode`.

Running the model yourself (Ollama, LM Studio)? Read [Local and self-hosted models](local-models.md) first: the context window must be at least 32K.

## 3. Put your repos in the workspace

Clone each repo into `~/work`: `git clone <repo url> ~/work/<repo>`. Change the folder in Settings, Connections, opencode.

## 4. Teach opencode each repo

Click **Draft guide** beside the repo in Settings, Knowledge, opencode context (or run `/onboard-repo <repo>` in a chat). It drafts `<repo>/AGENTS.md`: what the repo is, how to build and test it, its conventions. Read it there and fix anything wrong, because a wrong guide gives wrong plans. If the team already committed an `AGENTS.md`, the draft goes in `AGENTS.local.md` so theirs is untouched.

## 5. Map how your repos fit together

`~/work/AGENTS.md` tells opencode which repo does what. Workshop writes it from Settings, Knowledge (products, glossary, repos). See [knowledge.md](knowledge.md). A hand-written map can be imported there once.

## 6. Remember rules as you go

When you correct opencode, keep the rule: `/memory <repo> <rule>` for one repo, `/memory -global <rule>` for every repo. opencode context shows them, and you can edit them there.

## 7. Keep your preferences private

How you like the agents to work goes in `~/.config/eng-agents/personal/AGENTS.md`. Edit it in opencode context. The installer creates it with notes only, so it changes nothing until you write rules. Keep it there, not in the eng-agents repo, which is public.

Saving it in Workshop also updates its section in opencode's own `~/.config/opencode/AGENTS.md` (where Tandem's install puts it), so your next new chat uses it with no reinstall. Edited the file by hand? Run the install command again.

## 8. Keep company rules on the work computer

Rules that name your company, its systems or its code go in `~/.config/eng-agents/overlay/AGENTS.md` on the work computer only, edited in opencode context too ([eng-agents company onboarding](https://github.com/adavidson21/eng-agents/blob/main/docs/onboarding-company.md)). Keys stay in environment variables (step 2). Neither goes in a repo or on a personal computer.

## Then use it

Ask about your code in a new chat. To build something, run `/start new <what you want>` and follow the next command it prints; `/status` when lost. Every command is in eng-agents' [README](https://github.com/adavidson21/eng-agents#daily-use).
