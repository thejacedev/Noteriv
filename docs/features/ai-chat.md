---
title: AI Chat
---

# AI Chat

A chat beside your notes, with an AI model of your own choice (in the desktop app, since 4.7.0). It is for asking about a note or anything else while you write. It is off until you choose a provider.

You bring a key of your own from one of these:

| Provider | Where to make a key |
|---|---|
| Google Gemini | [aistudio.google.com](https://aistudio.google.com/apikey) |
| Groq | [console.groq.com](https://console.groq.com/keys) |
| OpenRouter | [openrouter.ai](https://openrouter.ai/settings/keys) |
| Cloudflare Workers AI | The Workers AI page of the [Cloudflare dashboard](https://dash.cloudflare.com/?to=/:account/ai/workers-ai), which also shows your account ID |

What a model costs, and how much you may use it for free, is up to the provider.

## Setting It Up

1. Go to Settings > AI and pick a **Provider**.
2. Paste the **Key** and click **Save**. For Cloudflare, fill in the **Account ID** too.
3. Type the name of a **Model**, or click **List** and pick one from the provider's list.

Each provider keeps its own key and model, so you can switch between them. To turn the chat off again, set **Provider** to **Off**. Click **Remove** beside a key to delete it from your computer.

## Asking

Open the panel with the chat button in the ribbon, which is there once you have chosen a provider, or run **Toggle AI Chat** from the command palette. The command has no default shortcut. You can give it one in Settings > Shortcuts.

- `Enter` sends the question and `Shift+Enter` starts a new line.
- The square button stops an answer. What had come of it is kept.
- **Copy** under an answer copies its Markdown.
- To ask about the open note, tick **Send “…” with the question** above the question. The note goes along with each question for as long as the box is ticked. In a new chat, **Explain this note** and **Summarize this note** send it once.
- The clock button lists your earlier chats, to go on with one or delete it. The **+** starts a new one.

Of a note longer than 100,000 characters only the beginning is sent, and of a long chat only the later part.

## What the AI Can and Cannot Do

It gets text and gives text. It cannot open, search, change or create notes, and nothing in an answer is carried out. To put an answer in a note, copy it.

An assistant that does work in your vault is another thing: see [MCP Server](../mcp/index.md).

Pictures in an answer are shown as links. A picture is loaded from its address as soon as it is drawn, and that address could carry text from your note.

An answer can be wrong. Check what matters.

## Privacy

- **Nothing is sent until you ask.** A question goes from your computer straight to the provider you chose, with the earlier messages of the same chat. Noteriv has no server in between.
- **A note is sent only when you say so**, with the box or one of the two buttons. A question that had a note with it shows the note's name.
- **What the provider does with it is up to its terms.** Some use what is sent on a free plan to improve their models.
- **Your key is kept in your system's password store** (the Secret Service or KWallet on Linux, the Keychain on macOS, the Credential Manager on Windows). If there is none, it is kept in memory until you close Noteriv. It is not in your vault or in Noteriv's settings, no sync carries it, and it is sent only to its own provider.
- **Your chats are kept on this computer**, outside the vault, up to the latest 100. No sync carries them.
