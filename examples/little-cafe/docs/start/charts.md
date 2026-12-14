---
title: Try interactive charts
description: Turn café orders into nine chart types and copy a chart into your own page.
order: 3
---

## When is the counter busiest?

Orders peak at 10 am. Hover over a point to see the count. These are fictional sales for one morning.

```vega-lite
{
  "$schema": "https://vega.github.io/schema/vega-lite/v6.json",
  "width": 420, "height": 210,
  "data": {"values": [
    {"Hour":"8 am","Orders":12}, {"Hour":"9 am","Orders":24},
    {"Hour":"10 am","Orders":36}, {"Hour":"11 am","Orders":18}
  ]},
  "mark": {"type":"line","point":true,"color":"#0d9488","tooltip":true},
  "encoding": {
    "x":{"field":"Hour","type":"ordinal","sort":null},
    "y":{"field":"Orders","type":"quantitative"}
  }
}
```

## Which drink sold the most?

Open **Table view → Chart** above the table. Start with **Bar**. Switch to **Pie** or **Treemap** to compare shares of the 90 orders. Try **Radar** to compare counts on three axes.

| Drink | Orders | Minutes per cup | Station |
| --- | ---: | ---: | --- |
| Latte | 45 | 4 | Espresso bar |
| Espresso | 30 | 2 | Espresso bar |
| Tea | 15 | 3 | Tea counter |

- **Scatter** compares two numbers. Choose **Minutes per cup** for X and **Orders** for Value.
- **Sankey** shows flows. Choose **Drink → Station** and use **Orders** for the width. Try **Heatmap** with the same columns.
- **Search & filter** narrows the rows. Clear the filter to restore all three drinks.

## Make a chart from CSV

Choose **Chart** above the CSV, then **Area** or **Line**. Use **Copy Markdown** and paste into **Edit → Source** to keep a snapshot in another page. Check it in **Split** before saving.

```csv
Hour,Orders
8 am,12
9 am,24
10 am,36
11 am,18
```

For a JSON array of records, choose **Chart** above the block.

```json
[{"Station":"Espresso bar","Orders":75},{"Station":"Tea counter","Orders":15}]
```

