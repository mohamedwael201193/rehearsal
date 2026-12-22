# Public records

`dc-purchase-orders-2025-03.json` holds 581 real purchase orders of the District of Columbia. **Public records, not a customer.**

- **Source:** PASS Purchase Orders, Office of Contracting and Procurement, [opendata.dc.gov](https://opendata.dc.gov). The exact query is in the file.
- **Licence:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- **Window:** the first 600 rows of March 2025 in a fixed order, chosen before any amount was seen. They cover 3 to 12 March. The publisher describes the set as orders above $2,500, yet it contains 72 at or below that.
- **Changes:** rows grouped by order number, commodity codes removed from names. Requester, supplier and title are left out because they can name private people. Seven orders are listed under two agencies in the source; their agency is unknown here.
- **Not in the records:** approvals, goals, teams. Zero-dollar and cancelled orders are kept.

Rebuild: `node scripts/import-public-records.mjs --fetch`. Replay: `npm run replay:public`.
Prepare Jira issues without sending them: `node scripts/import-public-records.mjs --jira-plan PUB`.
