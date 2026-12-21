# b2e-ai

**Live:** the demo, at the website in this repository's About box.
**Sister projects:** [b2e-shop](../../../b2e-shop) is the shop the agent talks to. [b2e-intro](../../../b2e-intro) is the intro page that explains all three.

![The demo: the agent's load test on the live shop](docs/screenshot.webp)

## Running the shop from an agent

One page shows an incident in the Nordfunk employee shop. The administrator writes to their agent:
„Im Ticket SHOP-142 schreibt Jana Peters, dass Bestellen im Mitarbeiter-Shop hängt. Stimmt das, und ist der Server ok?“
The agent asks GitHub, Jira, CheckMK, Selenium and the shop itself, all over MCP (Model Context Protocol).

1. Rule out the usual: no deploy is running, no maintenance is planned. CheckMK shows a host with room to spare, Selenium shows slow ordering.
2. Ask the shop, without a load test: `shop_health` and one test order. An import of a million lines holds the write lock; the supplier usually sends 13.
3. Stop the import after approval and look at the file: 13 devices, repeated about 77,000 times, four prices set to the UVP.
4. Undo the prices after approval and prove it with a test order.
5. Check with Selenium and CheckMK what an employee sees.
6. Run the short load test the administrator now asks for, against the live shop.
7. Ask Jana to confirm, write the postmortem, open follow-up tickets, one of them for the supplier.

- **Real:** the Nordfunk shop's calls and answers. `bin/record` fetched them from a shop running `bin/rails demo:incident`. Only the load test ran on the live shop on AWS (`production: true` in `szenario.yml`).
- **Re-enacted:** GitHub, Jira, CheckMK, Selenium, the prompts and the agent's replies. They are in `szenario.yml`, and the page marks their cards.
- **Times and numbers** in the re-enacted answers and the replies are filled in by `bin/record` from the recording (`{{fact}}` in `szenario.yml`, `FACTS` in `bin/record`), so they match every recording.
- **CheckMK and Selenium values** follow a measurement of the local shop during the import. The import keeps one core busy, about 52 % of a t3.small with 2 vCPU. In the browser, „In den Warenkorb“ took 0.4 to 0.7 s instead of 0.1 s, „Jetzt bestellen“ 1.0 to 1.2 s instead of 0.7 s.

The page looks like a coding agent's chat. Only the shop's cards wear Nordfunk's colors, like an MCP app.
The shop and the company are made up. All data is demo data.

## Viewing

Open `index.html` in a browser. No server is needed.

## Files

| File | Contents |
| --- | --- |
| `szenario.yml` | The seven prompts, the tool calls, the answers of GitHub, Jira, CheckMK and Selenium, and the agent's replies |
| `bin/record` | Sends the Nordfunk calls to the shop, fills in the facts and writes `aufnahme.js` |
| `aufnahme.js` | The recording. Do not edit by hand |
| `index.html`, `demo.js`, `demo.css` | The page: a player without a library |

## Recording again

The recording really orders, stops and undoes things. So it runs against a fresh shop database, not your development data.
In the shop's folder:

```sh
export DATABASE_URL=sqlite3:/tmp/ki-demo.sqlite3
bin/rails db:prepare
bin/rails runner 'puts User.find_by(admin: true).mcp_token'

SHOP_URL=http://localhost:3301 bin/rails server -p 3301   # terminal 1, at least 30 minutes before the import
bin/rails demo:incident                                   # terminal 2, about 90 seconds before a quarter hour
```

Selenium runs every quarter hour. Its first run after the import starts is the red one; Jana's ticket comes two minutes later.
Two green runs should lie between the server's start and the import: the start stands for the last deploy, which GitHub shows.
About four minutes after the import starts, here:

```sh
ADMIN_TOKEN=<token> bin/record
```

`bin/record --texts` keeps the shop's recorded answers and fills in only the texts again.
Finally stop the server and delete the database.
