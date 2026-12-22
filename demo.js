// Plays back the incident as a chat with an agent. The chat starts empty; the
// person sends each prompt from the composer. The agent calls its tools one
// after the other, asks before one that changes the shop, and writes its reply
// word by word.
//
// The Nordfunk calls and answers are recorded (bin/record). GitHub, Jira, CheckMK,
// Selenium, the prompts, the replies and the agent's pauses are re-enacted.
// The intro page, the shop and the code, as the upload names them (links.js).
// They open in a new tab, so leaving does not lose the chat played so far.
const links = document.querySelector("#links")
const MARKS = { "Worum es geht": "intro", Shop: "shop", Code: "code" }
for (const [name, url] of Object.entries(globalThis.LINKS ?? {})) links.append(Object.assign(element("a", `to-${MARKS[name]}`, name), { href: url, target: "_blank", rel: "noopener" }))
links.hidden = !links.children.length

// Light, dark or auto, like on the intro page and in the shop. Auto follows the system;
// light and dark stay in this browser until somebody switches back.
const themeButton = document.querySelector("#theme")
const THEMES = { auto: "Auto", light: "Hell", dark: "Dunkel" }
const NEXT_THEME = { auto: "light", light: "dark", dark: "auto" }
function showTheme() {
  const theme = document.documentElement.dataset.theme || "auto"
  themeButton.firstElementChild.textContent = THEMES[theme]
  themeButton.dataset.state = theme
  themeButton.ariaLabel = `Farbschema: ${THEMES[theme]}. Klick wechselt zu ${THEMES[NEXT_THEME[theme]]}.`
}
themeButton.addEventListener("click", () => {
  const theme = NEXT_THEME[document.documentElement.dataset.theme || "auto"]
  if (theme === "auto") delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
  try { theme === "auto" ? localStorage.removeItem("theme") : localStorage.setItem("theme", theme) } catch {}
  showTheme()
})
showTheme()
themeButton.hidden = false

const chat = document.querySelector("#chat")
const dock = document.querySelector(".dock")
const composer = document.querySelector("#composer")
const still = matchMedia("(prefers-reduced-motion: reduce)").matches
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, still ? 0 : milliseconds))

const SERVERS = {
  nordfunk: { name: "Nordfunk", mark: "N", note: `${AUFNAHME.tools.length} Tools · der Shop, echte MCP-Tools und Responses, vorab aufgezeichnet zu Demo-Zwecken` },
  jira: { name: "Jira", mark: "J", note: "Tickets · nachgestellt", acted: true },
  checkmk: { name: "CheckMK", mark: "C", note: "der Host · nachgestellt", acted: true },
  selenium: { name: "Selenium", mark: "S", note: "Browser-Journeys · nachgestellt", acted: true },
  github: { name: "GitHub", mark: "G", note: "Deployments · nachgestellt", acted: true }
}

// How a Nordfunk card is colored: by the state in the shop's data, never by its words.
const STATES = {
  shop_health: data => data.health.healthy ? "ok" : "alert",
  run_order_test: data => ({ passed: "ok", slow: "warn", failed: "alert" })[data.order_test.state],
  list_imports: data => data.imports[0]?.status === "running" ? "warn" : "ok",
  import_changes: data => data.changes.some(change => change.state === "standing") ? "alert" : "ok"
}

const stateOf = call => call.server === "nordfunk" ? STATES[call.tool]?.(call.response.result.structuredContent) : call.state

let next = 0 // the step whose prompt is up
let busy = false

// ---- Building blocks -------------------------------------------------------

function element(tag, className = "", text) {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const copy = id => document.getElementById(id).content.firstElementChild.cloneNode(true)

// "Mitscrollen" follows the chat down, unless the person turned it off; the page remembers.
const follow = document.querySelector("#follow")
follow.checked = localStorage.getItem("mitscrollen") !== "aus"
follow.addEventListener("change", () => localStorage.setItem("mitscrollen", follow.checked ? "an" : "aus"))

// Down only: scrolling an element into view would also move a wide page sideways.
function show(node) {
  if (follow.checked) scrollTo({ top: document.documentElement.scrollHeight, behavior: still ? "auto" : "smooth" })
  return node
}

const serverMark = id => element("span", `server-mark ${id}`, SERVERS[id].mark)
const label = call => `${SERVERS[call.server].name} · ${call.tool}`

// A little Markdown, built as DOM nodes, never as HTML: paragraphs, lists
// ("- "), tables ("| a | b |"), **bold** and `code`.
function markdown(text, target) {
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split("\n")
    if (lines.every(line => line.startsWith("|"))) target.append(table(lines))
    else if (lines.every(line => line.startsWith("- "))) target.append(list(lines))
    else target.append(...paragraphs(lines))
  }
  return target
}

// Lines before a list belong to it as its lead-in, like "Erledigt." above three points.
function paragraphs(lines) {
  const start = lines.findIndex(line => line.startsWith("- "))
  if (start < 1) return [ inline(element("p"), lines.join(" ")) ]
  return [ inline(element("p"), lines.slice(0, start).join(" ")), list(lines.slice(start)) ]
}

function inline(target, text) {
  for (const part of text.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
    if (part.startsWith("**")) target.append(element("strong", "", part.slice(2, -2)))
    else if (part.startsWith("`")) target.append(element("code", "", part.slice(1, -1)))
    else target.append(part)
  }
  return target
}

function list(lines) {
  const node = element("ul")
  node.append(...lines.map(line => inline(element("li"), line.slice(2))))
  return node
}

// A result that ends in ✓ or ✗ is colored, and says in words what its mark means.
// A monitoring state becomes a badge in its usual color; its word stays.
const RESULTS = { "✓": [ "passed", "bestanden" ], "✗": [ "failed", "fehlgeschlagen" ] }
const STATUSES = { OK: "ok", WARN: "warn", CRIT: "alert", UNKNOWN: "unknown" }

function cell(tag, text) {
  const node = element(tag)
  if (STATUSES[text]) {
    node.append(element("span", `status ${STATUSES[text]}`, text))
    return node
  }

  inline(node, text)
  const [ result, words ] = RESULTS[text.at(-1)] ?? []
  if (result) Object.assign(node, { className: result, ariaLabel: `${text.slice(0, -1).trim()}, ${words}` })
  return node
}

// In a box of its own that scrolls sideways, so that a wide table never widens the page.
function table([ header, , ...rows ]) {
  const cells = (line, tag) => line.slice(1, -1).split("|").map(text => cell(tag, text.trim()))
  const node = element("table")
  node.createTHead().insertRow().append(...cells(header, "th"))
  const body = node.createTBody()
  for (const row of rows) body.insertRow().append(...cells(row, "td"))
  const box = element("div", "wide")
  box.append(node)
  return box
}

// What was sent and what came back. For a re-enacted server, the same shape is built here.
function jsonRpc(call) {
  const request = call.request ?? { jsonrpc: "2.0", method: "tools/call", params: { name: call.tool, arguments: call.arguments ?? {} } }
  const response = call.response ?? { jsonrpc: "2.0", result: { content: [ { type: "text", text: call.result } ] } }
  return [ request, response ].map(message => JSON.stringify(message, null, 2)).join("\n\n")
}

// ---- A tool call: a one-line chip, or a card when it is evidence -------------

// A re-enacted server says so, on its chips and on its cards.
const actedMark = call => SERVERS[call.server].acted ? [ element("span", "acted", "nachgestellt") ] : []

function chip(call) {
  const node = copy("tool-call")
  node.querySelector(".server-mark").replaceWith(serverMark(call.server))
  node.querySelector(".label").textContent = label(call)
  node.querySelector(".state").before(...actedMark(call))
  node.querySelector(".result").textContent = call.result
  node.querySelector(".json").textContent = jsonRpc(call)
  return node
}

// What the server said, as an MCP app would show it: the first line as the
// headline, colored by its state, then the rest. Nordfunk's cards wear the
// shop's colors; the re-enacted ones say that they are.
function card(call) {
  const node = copy("card")
  node.classList.add(call.server)
  node.querySelector(".server-mark").replaceWith(serverMark(call.server))
  node.querySelector(".label").textContent = label(call)
  node.querySelector("header").append(...actedMark(call))

  const [ headline, ...rest ] = call.result.split("\n\n")
  const body = node.querySelector(".body")
  body.append(inline(element("p", `headline ${stateOf(call) ?? ""}`), headline))
  if (rest.length) markdown(rest.join("\n\n"), body)
  node.querySelector(".json").textContent = jsonRpc(call)
  return node
}

async function callTool(call, turn) {
  if (call.confirm) await approve(call)

  const line = show(turn.appendChild(chip(call)))
  await pause(900)
  if (call.card) line.replaceWith(show(card(call)))
  else line.querySelector(".state").textContent = "✓"
  await pause(500)
}

// Like an agent before a tool marked as destructive: it waits for a yes, in the
// composer's place, where the person is looking.
async function approve(call) {
  const box = copy("approval")
  box.querySelector(".server-mark").replaceWith(serverMark(call.server))
  box.querySelector(".label").textContent = label(call)
  box.querySelector(".arguments").textContent = JSON.stringify(call.arguments)
  box.querySelector(".why").textContent = `${call.confirm} Dies ist ein Eingriff in einen produktiven Server.`
  const allow = box.querySelector("button")

  composer.hidden = true
  show(dock.appendChild(box))
  allow.focus({ preventScroll: true })
  await new Promise(resolve => allow.addEventListener("click", resolve, { once: true }))
  box.remove()
  composer.hidden = false
}

// ---- One turn of the conversation -----------------------------------------

async function ask(step) {
  busy = true
  showDraft()
  // Like a chat app, the conversation is named once its first prompt is sent.
  document.querySelector("#title").textContent = AUFNAHME.title
  show(chat.appendChild(markdown(step.prompt, element("div", "message person"))))
  await pause(500)

  const turn = show(chat.appendChild(element("div", "message agent")))
  for (const call of step.calls) await callTool(call, turn)
  await write(step.answer, turn)

  next += 1
  busy = false
  showDraft()
}

// The reply is in the page from the start; CSS fades its words in one after the other.
async function write(answer, turn) {
  const reply = markdown(answer, element("div", "reply"))
  // A space alone, as between a time and a file name, stays a word of its own.
  const words = textNodes(reply).flatMap(text => {
    const spans = (text.data.match(/\s*\S+\s*|\s+/g) ?? []).map(word => element("span", "word", word))
    text.replaceWith(...spans)
    return spans
  })
  words.forEach((word, index) => { word.style.animationDelay = `${index * 25}ms` })
  show(turn.appendChild(reply))
  await pause(words.length * 25 + 300)
  show(reply)
}

function textNodes(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes = []
  while (walker.nextNode()) nodes.push(walker.currentNode)
  return nodes
}

// ---- Around the chat --------------------------------------------------------

// The next prompt, typed into the input as a person would; greyed while the agent works
// or when all is said. It can be sent once it is typed.
async function showDraft() {
  const step = AUFNAHME.steps[next]
  const draft = document.querySelector("#draft")
  const send = document.querySelector(".send")
  draft.classList.toggle("waiting", busy || !step)
  send.disabled = true
  if (busy || !step) return void (draft.textContent = busy ? "Der Agent arbeitet …" : "„Neu starten“ spielt das Gespräch noch einmal.")

  await type(step.prompt, draft)
  send.disabled = false
}

// Letter by letter, a little uneven, with a short stop after a comma or a full stop.
async function type(text, target) {
  if (still) return void (target.textContent = text)

  target.textContent = ""
  target.classList.add("typing")
  for (const letter of text) {
    target.textContent += letter
    await pause(/[.,?!]/.test(letter) ? 180 : 18 + Math.random() * 32)
  }
  target.classList.remove("typing")
}

function showServers() {
  document.querySelector("#servers").replaceChildren(...Object.entries(SERVERS).map(([ id, server ]) => {
    const item = element("li", server.acted ? "acted" : "")
    const text = element("span")
    text.append(element("strong", "", server.name), element("small", "", server.note))
    item.append(serverMark(id), text)
    return item
  }))
}

composer.addEventListener("submit", event => {
  event.preventDefault()
  if (!busy && AUFNAHME.steps[next]) ask(AUFNAHME.steps[next])
})
document.querySelector("#restart").addEventListener("click", () => { if (!busy) location.reload() })

const recordedAt = new Date(AUFNAHME.recorded_at)
const clock = recordedAt.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
document.querySelector("#clock").textContent = clock
document.querySelector("#recorded-at").textContent = `${recordedAt.toLocaleDateString("de-DE")} um ${clock} Uhr`
showServers()
showDraft()

// Beside the chat there is room for what is real; on a phone it stays folded.
document.getElementById("real").open = matchMedia("(min-width: 48rem)").matches
