---
title: Smart Table
description: Explore thirteen views, inline editing, linked records and formulas.
order: 1
---

## Application directory

Open ITSM for its account and notes. Choose a secret to store a reference. Switch to Grid and double-click a cell to edit it. Select rows to duplicate or delete them. Use the menu to save a named view.

| System | Module | Description | Link | Account | Password | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| HR Portal | People | Staff directory | https://hr.example.com | demo-hr |  | Training accounts |
| ITSM | Service Catalog | IT requests | https://itsm.example.com | demo-user |  | Submit tickets here. |
| CRM | Contacts | Customer records | https://crm.example.com | demo-sales |  | Test environment |

<!--atlas-table:1 {"id":"demo_expandable","mode":"expandable","title":"Applications","columns":[{"id":"c0","name":"System","type":"text","detail":false},{"id":"c1","name":"Module","type":"text","detail":false},{"id":"c2","name":"Description","type":"text","detail":false},{"id":"c3","name":"Link","type":"url","detail":true},{"id":"c4","name":"Account","type":"text","detail":true},{"id":"c5","name":"Password","type":"secret","detail":true},{"id":"c6","name":"Notes","type":"notes","detail":true}],"ids":["r0","r1","r2"]} -->

## Sales and formulas

Change Units or Price. The Total column uses named fields. The summary below uses cell addresses from Sales. The first data row is row 1.

| Item | Units | Price | Total |
| --- | --- | --- | --- |
| Latte | 12 | 4 | =[Units]*[Price] |
| Tea | 8 | 3 | =[Units]*[Price] |
| Espresso | 15 | 2 | =[Units]*[Price] |

<!--atlas-table:1 {"id":"demo_grid","mode":"grid","title":"Sales","columns":[{"id":"c0","name":"Item","type":"text","detail":false},{"id":"c1","name":"Units","type":"number","detail":false},{"id":"c2","name":"Price","type":"currency","detail":false},{"id":"c3","name":"Total","type":"formula","detail":true}],"ids":["r0","r1","r2"]} -->

| Day | Revenue | Target | Result |
| --- | --- | --- | --- |
| Monday | =SUM(Sales!D1:D3) | 100 | =IF([Revenue]>=[Target],"Met","Review") |

<!--atlas-table:1 {"id":"demo_record","mode":"record","title":"Daily summary","columns":[{"id":"c0","name":"Day","type":"text","detail":false},{"id":"c1","name":"Revenue","type":"formula","detail":false},{"id":"c2","name":"Target","type":"number","detail":false},{"id":"c3","name":"Result","type":"formula","detail":true}],"ids":["r0"]} -->

## Operations

Drag a card to change its status. Select a row in a calendar to edit its dates.

| Task | Status | Owner | System |
| --- | --- | --- | --- |
| Review access | Queued | Sam | r0 |
| Set up tablet | Working | Alex | r1 |
| Test sign-in | Done | Mia | r2 |

<!--atlas-table:1 {"id":"demo_kanban","mode":"kanban","title":"Requests","columns":[{"id":"c0","name":"Task","type":"text","detail":false},{"id":"c1","name":"Status","type":"status","detail":false,"options":"Queued,Working,Done"},{"id":"c2","name":"Owner","type":"text","detail":false},{"id":"c3","name":"System","type":"relation","detail":true,"options":"Applications"}],"ids":["r0","r1","r2"]} -->

| Task | Start | Owner |
| --- | --- | --- |
| Check backups | 2026-12-07 | Alex |
| Replace drive | 2026-12-15 | Sam |
| Test restore | 2026-12-16 | Mia |

<!--atlas-table:1 {"id":"demo_calendar","mode":"calendar","title":"Maintenance","columns":[{"id":"c0","name":"Task","type":"text","detail":false},{"id":"c1","name":"Start","type":"date","detail":false},{"id":"c2","name":"Owner","type":"text","detail":false}],"ids":["r0","r1","r2"]} -->

| Phase | Start | End |
| --- | --- | --- |
| Design | 2026-12-01 | 2026-12-06 |
| Trial | 2026-12-07 | 2026-12-12 |
| Launch | 2026-12-13 | 2026-12-15 |

<!--atlas-table:1 {"id":"demo_timeline","mode":"timeline","title":"Rollout","columns":[{"id":"c0","name":"Phase","type":"text","detail":false},{"id":"c1","name":"Start","type":"date","detail":false},{"id":"c2","name":"End","type":"date","detail":false}],"ids":["r0","r1","r2"]} -->

## Inventory

Use Parent to build a hierarchy. Choose a group or a metric to change the summary.

| Name | Parent | Location |
| --- | --- | --- |
| Production |  | DC1 |
| Web | Production | DC1 |
| Database | Production | DC1 |
| Staging |  | DC2 |
| Test | Staging | DC2 |

<!--atlas-table:1 {"id":"demo_tree","mode":"tree","title":"Infrastructure","columns":[{"id":"c0","name":"Name","type":"text","detail":false},{"id":"c1","name":"Parent","type":"text","detail":false},{"id":"c2","name":"Location","type":"text","detail":false}],"ids":["r0","r1","r2","r3","r4"]} -->

| Device | Status | Owner | Rating |
| --- | --- | --- | --- |
| Tablet | In use | Mia | 5 |
| Laptop | Available | Sam | 4 |
| Printer | Service | Alex | 3 |

<!--atlas-table:1 {"id":"demo_gallery","mode":"gallery","title":"Equipment","columns":[{"id":"c0","name":"Device","type":"text","detail":false},{"id":"c1","name":"Status","type":"status","detail":false},{"id":"c2","name":"Owner","type":"text","detail":false},{"id":"c3","name":"Rating","type":"rating","detail":true}],"ids":["r0","r1","r2"]} -->

| Supply | Category | Quantity |
| --- | --- | --- |
| Tea | Drinks | 40 |
| Beans | Drinks | 60 |
| Cups | Packaging | 90 |

<!--atlas-table:1 {"id":"demo_grouped","mode":"grouped","title":"Stock","columns":[{"id":"c0","name":"Supply","type":"text","detail":false},{"id":"c1","name":"Category","type":"text","detail":false},{"id":"c2","name":"Quantity","type":"number","detail":false}],"ids":["r0","r1","r2"]} -->

## Permissions and comparison

Toggle the sample permissions. These checkboxes only change this document. They do not grant access to any system.

| Role | Read | Write | Admin |
| --- | --- | --- | --- |
| Viewer | true | false | false |
| Editor | true | true | false |
| Owner | true | true | true |

<!--atlas-table:1 {"id":"demo_matrix","mode":"matrix","title":"Permissions","columns":[{"id":"c0","name":"Role","type":"text","detail":false},{"id":"c1","name":"Read","type":"checkbox","detail":false},{"id":"c2","name":"Write","type":"checkbox","detail":false},{"id":"c3","name":"Admin","type":"checkbox","detail":true}],"ids":["r0","r1","r2"]} -->

| Plan | Storage | Seats |
| --- | --- | --- |
| Basic | 5 GB | 2 |
| Team | 20 GB | 10 |

<!--atlas-table:1 {"id":"demo_transpose","mode":"transpose","title":"Compare plans","columns":[{"id":"c0","name":"Plan","type":"text","detail":false},{"id":"c1","name":"Storage","type":"text","detail":false},{"id":"c2","name":"Seats","type":"number","detail":false}],"ids":["r0","r1"]} -->

## Reporting

Select a number to see its source rows. Try SUM for revenue by region and product.

| Order | Region | Product | Amount |
| --- | --- | --- | --- |
| A | East | Tea | 24 |
| B | East | Coffee | 48 |
| C | West | Coffee | 36 |
| D | West | Tea | 12 |

<!--atlas-table:1 {"id":"demo_pivot","mode":"pivot","title":"Revenue","columns":[{"id":"c0","name":"Order","type":"text","detail":false},{"id":"c1","name":"Region","type":"text","detail":false},{"id":"c2","name":"Product","type":"text","detail":false},{"id":"c3","name":"Amount","type":"number","detail":true}],"ids":["r0","r1","r2","r3"]} -->

| Day | Orders |
| --- | --- |
| Monday | 35 |
| Tuesday | 42 |
| Wednesday | 39 |

<!--atlas-table:1 {"id":"demo_chart","mode":"chart","title":"Weekly orders","columns":[{"id":"c0","name":"Day","type":"text","detail":false},{"id":"c1","name":"Orders","type":"number","detail":false}],"ids":["r0","r1","r2"]} -->

## Contact directory

Region and Office span rows. Contact Info groups three columns, and Shared reception spans two cells in one row.

Choose the table pencil and double-click Maya's phone number. Press **Shift+Enter** to add another line in the same Text cell.

| ID | Region | Office | First Name | Last Name | Phone |
| --- | --- | --- | --- | --- | --- |
| 10 | Western | Calgary | Maya | Chen | 555-0101&#10;Ext. 24 |
| 15 | Western | Calgary | Leo | Park | 555-0102 |
| 20 | Western | Victoria | Nora | Patel | 555-0103 |
| 25 | Western | Victoria | Shared reception |  | 555-0104 |
| 30 | Eastern | Toronto | Eli | Brooks | 555-0105 |
| 35 | Eastern | Toronto | Ava | Kim | 555-0106 |

<!--atlas-table:1 {"id":"demo_merge_contacts","title":"Contact directory","mode":"grid","columns":[{"id":"c0","name":"ID","type":"text","detail":false},{"id":"c1","name":"Region","type":"text","detail":false},{"id":"c2","name":"Office","type":"text","detail":false},{"id":"c3","name":"First Name","type":"text","detail":false},{"id":"c4","name":"Last Name","type":"text","detail":false},{"id":"c5","name":"Phone","type":"text","detail":false}],"headerGroups":[{"label":"Contact Info","columns":["c3","c4","c5"]}],"cellMerges":[{"rows":["r0","r1","r2","r3"],"columns":["c1"]},{"rows":["r4","r5"],"columns":["c1"]},{"rows":["r0","r1"],"columns":["c2"]},{"rows":["r2","r3"],"columns":["c2"]},{"rows":["r4","r5"],"columns":["c2"]},{"rows":["r3"],"columns":["c3","c4"]}],"literals":{"1:5":"555\u002d0101\nExt. 24"},"ids":["r0","r1","r2","r3","r4","r5"]} -->
