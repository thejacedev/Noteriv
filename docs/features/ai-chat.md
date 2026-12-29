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

Since 4.10.0 you can also use any other service that works like OpenAI's, or a model that runs on your own computer: see [Your Own Address](#your-own-address).

What a model costs, and how much you may use it for free, is up to the provider.

## Setting It Up

1. Go to Settings > AI and pick a **Provider**.
2. Paste the **Key** and click **Save**. For Cloudflare, fill in the **Account ID** too.
3. Type the name of a **Model**, or click **List** and pick one from the provider's list.

Each provider keeps its own key and model, so you can switch between them. To turn the chat off again, set **Provider** to **Off**. Click **Remove** beside a key to delete it from your computer.

## Your Own Address

Many services and programs understand the same requests as OpenAI's API. To use one of them, choose **Other, at your own address** as the **Provider** (since 4.10.0) and fill in:

1. **Address**: where its API is. Click **Save**. Most end in `/v1`.
2. **Key**: only if it asks for one. Services do, and programs on your own computer mostly do not.
3. **Model**: type its name, or click **List**. If the server has no list, type the name.

| For example | Address |
|---|---|
| Ollama, on this computer | `http://localhost:11434/v1` |
| LM Studio, on this computer | `http://localhost:1234/v1` |
| Mistral | `https://api.mistral.ai/v1` |
| OpenAI | `https://api.openai.com/v1` |

With a model on your own computer, nothing you ask leaves it. Noteriv does not install or start such a model: Ollama or LM Studio has to be running.

An address outside this computer has to begin with `https://`, so that nobody on the way can read your notes. That goes for another computer in your home as well.

A key belongs to the server you saved it for. When you change the address to another server, that server does not get the key, and you enter its own. Going back to the first address finds its key again.

## Asking

Open the panel with the chat button in the ribbon, which is there once you have chosen a provider, or run **Toggle AI Chat** from the command palette. The command has no default shortcut. You can give it one in Settings > Shortcuts.

- `Enter` sends the question and `Shift+Enter` starts a new line.
- The square button stops an answer. What had come of it is kept.
- **Copy** under an answer copies its Markdown.
- **Save as note** under an answer makes a new note of it and opens it (since 4.8.0). The note goes where your new notes go. It is named after the heading the answer begins with, or else after your question.
- To ask about the open note, tick **Send “…” with the question** above the question. The note goes along with each question for as long as the box is ticked. In a new chat, **Explain this note** and **Summarize this note** send it once.
- The clock button lists your earlier chats, to go on with one or delete it. The **+** starts a new one.

Of a note longer than 100,000 characters only the beginning is sent, and of a long chat only the later part. An [image stored in the note](../editor/formatting-toolbar.md#images-stored-in-the-note) is not sent, only its alt text (since 4.10.0).

## What the AI Can and Cannot Do

It gets text and gives text. It cannot open, search, change or create notes, and nothing in an answer is carried out. An answer becomes a note only when you click **Save as note**, and that never changes a note you already have.

An assistant that does work in your vault is another thing: see [MCP Server](../mcp/index.md).

Pictures in an answer are shown as links. A picture is loaded from its address as soon as it is drawn, and that address could carry text from your note.

For the same reason, an answer you save as a note has links in place of pictures from the web. Raw HTML that could load something is kept as text, with a space after its `<`, and a diagram that loads a picture or holds a web link is kept as text too. Code blocks and pictures from your vault stay as they are.

An answer can be wrong. Check what matters.

## Privacy

- **Nothing is sent until you ask.** A question goes from your computer straight to the provider you chose, with the earlier messages of the same chat. Noteriv has no server in between.
- **A note is sent only when you say so**, with the box or one of the two buttons. A question that had a note with it shows the note's name.
- **What the provider does with it is up to its terms.** Some use what is sent on a free plan to improve their models.
- **Your key is kept in your system's password store** (the Secret Service or KWallet on Linux, the Keychain on macOS, the Credential Manager on Windows). If there is none, it is kept in memory until you close Noteriv. It is not in your vault or in Noteriv's settings, no sync carries it, and it is sent only to its own provider. A key for an address of your own is sent only to that server.
- **Your chats are kept on this computer**, outside the vault, up to the latest 100. No sync carries them.
