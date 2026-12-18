# Offcut Atlas

**A local quoting and job-costing desk for small sign workshops.** Price a batch of rectangular signs, see which sheet fits, put it on hold, then record which pieces actually came back. Follow a remnant into its next job without treating its value as revenue.

[Try the live workshop](https://arindamchatterjee007.github.io/offcut-atlas/) · [Licence and permissions](LICENSE)

**All rights reserved by [@ArindamChatterjee007](https://github.com/ArindamChatterjee007).** You can try the demo and share links. The source is public for review, not open source. The [licence](LICENSE) allows SCDL assessment; other reuse requires written permission unless permitted by law or GitHub's terms. Do not submit this project as your own.

An independent C-PGDBA Information Technology student project for **Symbiosis Centre for Distance Learning (SCDL), Pune**. The workshop and all example orders are fictional. Open **Project brief** in the app for shortcuts to the planner, profitability report and reconciliation.

The hosted demo runs the same Python code through [Pyodide](https://pyodide.org/) in a browser worker. It downloads the runtime and SQLite from jsDelivr. Each tab has its own in-memory example: use fictional data and reload to reset.

![Workshop overview showing the 3D cutting map, active reservations and actual contribution by job](preview.png)

## Run locally for authorised evaluation

Use a current Python 3 installation with SQLite (Python 3.12 recommended) and a modern browser. The application uses only the Python standard library. No accounts, package install, build step or external services.

From the extracted [source archive](https://github.com/ArindamChatterjee007/offcut-atlas/archive/refs/heads/main.zip):

```sh
python3 app.py --demo --open
```

On Windows use `py -3 app.py --demo --open`. If the browser does not open, visit the address printed in the terminal, normally http://127.0.0.1:8765. Use `--port 0` to choose an available port. Stop with Ctrl+C.

- `--demo` uses `data/demo.sqlite3`. The fictional jobs are loaded once. Subsequent changes persist. To start the demonstration over, stop the app and rename **only** the demo database.
- `python3 app.py --open` opens a separate, initially empty `data/workshop.sqlite3`. Start with **Receive sheet**. Keep a backup: stop the server, copy this file to a private location and restore only while the app is stopped.
- This is a trusted, single-workstation tool. The browser talks to a loopback server. There is no login, remote access layer or database encryption. Do not expose the server to a network. Share source, not your database.

## A five-minute trial

Start on **Overview**. Use the arrows to change the reservation, or select its name to open the job card. **3D** separates the pieces for inspection. **Plan** draws the same grid flat and is always used for printing. Depth and spacing in 3D are illustrative; use the stated dimensions for cutting. Select **Parts**, **Offcuts** or **Trim / loss** for the exact area in square millimetres. Select it again to clear the highlight. On closed jobs, only confirmed returns are counted as offcuts.

Switch **Actual / Plan** to compare contributions on the same closed jobs. The margin uses total contribution divided by total net sales (or the total quoted when viewing the plan). It is unavailable if the denominator is zero. The four summary cards link directly to the relevant stock, reservations and reports.

1. In a fresh demo, open **Jobs → J-002**. What looked like an INR 80 gain became a loss of INR 50. One INR 100 piece never came back, and five extra minutes cost INR 30.
2. Open **Planner → Compare sheets** using the prefilled example. The offcut S-003 costs INR 172.78 to use; full sheet S-012 costs INR 172.99. The difference is only 21 paise. Switch between them to see how different the prices become if nothing returns.
3. Select S-003. Choose either price card to try the target of INR 611.12 or INR 878.58 if nothing comes back. You can also type a different agreed total. Both contribution figures update. **Reserve sheet** at INR 611.12. Print the job card or release the sheet if no cut was made.
4. Choose **Close job**, leave the time and sale unchanged, and tick only pieces physically returned. The two material figures show how the original INR 360 is split. With both pieces, INR 187.22 returns to stock and contribution is INR 183.34. With neither, contribution is **minus INR 3.88**. Closing is final; use the demo to experiment.
5. In **Reports**, follow the new piece IDs in **Offcut trail** and check **Cost reconciliation**. Every material should have a zero gap. All six reports support CSV and browser printing.

## Operating rules

- Enter one sheet per intake, with its own rack and acquisition cost. Include thickness and finish in the material name. A repeated job name is allowed; the generated sheet and job IDs are the identifiers.
- A batch contains 1–100 identical rectangles cut from one sheet. Dimensions are integer millimetres. Kerf is the width lost between neighbouring parts and at the trimmed edges. A final edge may use less than a full kerf. Disable rotation when print or grain direction matters.
- The planner enumerates row-major grids, both first-trim directions and, if permitted, a uniform quarter turn. It keeps the best layout for each free sheet. Only rectangular returns of at least 100 mm on **both** edges qualify. A partial last row can leave a third return. This is not mixed-size nesting or machine-control software.
- Each return carries the source cost times its area fraction, rounded **down** to a paisa. The rest goes to the job. Rejected returns increase actual cost. Intact returns inherit their rack and material; physically label them with their new IDs. No return is counted as income.
- Plans are ranked by material charge, then existing offcut, lower waste area, smaller sheet and ID. The operator can choose a different sheet or override the target price. Check the no-return price when a remainder is unlikely to survive.
- Labour is rounded half up to paise. Target price is direct cost divided by one minus the desired **sales margin**, rounded up. The price applies to the whole batch. Contribution excludes fixed overheads and tax; it is neither net business profit nor cash collected.
- Data is local and dates are UTC. Cancellation releases an uncut sheet. A closed job cannot be reopened. Reject damaged pieces at close; later write-offs and corrections are not implemented. Do not use this prototype as the sole statutory or production ledger.

## Verify and explore

```sh
python3 -m unittest discover -s tests -v
```

The tests use temporary databases. They exercise geometry, price rounding, simultaneous reservations, rejection and rollback, persistence, the offcut downside case and all CSV endpoints.

| File | Responsibility |
| --- | --- |
| [cutting.py](cutting.py) | Shape search, valuation, validated input and target pricing |
| [schema.sql](schema.sql) | Four stored relations, one live-claim index and stock view |
| [workshop.py](workshop.py) | Reservations, completion, release and job read model |
| [reports.py](reports.py) | Six reporting tables and CSV formatting |
| [app.py](app.py) | Local HTTP entry point, static assets and JSON operations |
| [demo.py](demo.py) | Reproducible fictional cases using the workshop operations |
| [web/sheet.js](web/sheet.js) | Scaled SVG projections, area highlights and layout replay |
| [index.html](index.html) and [web/](web/) | Responsive controls, financial displays and worker or local HTTP transport |
| [tests/](tests/) | Standard-library regression suite |

The stock report is a snapshot, the cut queue lists outstanding commitments, job profitability and yield include closed jobs only, the trail includes historical returns, and reconciliation groups all acquisition cost by material. A zero gap checks the ledger arithmetic, not the physical condition of a piece.

On small screens work orders become cards and navigation moves to the bottom. Focus a wide table and use the arrow keys to scroll, or swipe horizontally. **Replay layout** runs the placement sequence again. The waveform button in the header switches animations off or on for this session. Motion controls are hidden when the device requests reduced motion. Printouts never animate.

The public demo is a static GitHub Pages site served from the main branch root. Its [connection module](web/connection.js) starts the worker; the desktop server serves [local.js](web/local.js) at the same URL to talk only to the local database. No production or student data is needed for either edition.
