---
title: Writing examples
description: Markdown, D2 and Mermaid examples for project documentation
order: 1
---

# Writing examples

Copy only the parts you need into a topic under `docs/`, then replace sample content with verified facts.

## What does the terminal display?

The terminal displays the order number. A single fact needs only a sentence.

The next two examples answer different questions about the same order. Pick the one your reader needs.

## Where does an order go?

The café terminal reaches the order service over a site-to-site VPN. Keep network boundaries and the connection visible.

```d2
direction: right
store: Café network {
  pos: POS terminal
  router: VPN router
  pos -> router
}
vpc: AWS VPC {
  gateway: VPN gateway
  api: Order service {icon: /icons/aws/ec2.png}
  gateway -> api
}
store.router <-> vpc.gateway: Site-to-Site VPN
```

## When does the customer receive confirmation?

The terminal receives an order number after the service stores the order.

```mermaid
sequenceDiagram
  participant POS as Café terminal
  participant API as Order service
  participant DB as Orders database
  POS->>API: Submit order
  API->>DB: Insert order
  DB-->>API: Order number
  API-->>POS: Confirm order number
```

## Reuse an existing drawing

Upload the original Draw.io file and use Atlas to insert it into the article. The resulting block has this form. Replace the placeholder with the URL Atlas generated for that attachment.

````markdown
```artifact
{"name":"order-flow.drawio","src":"/api/media/REPLACE_WITH_ATTACHMENT_ID","collapsed":true}
```
````

## Structured references

[API example](openapi.yaml) · [Schema example](schema.sql) · [JSON example](reference.json)

Use the app's upload/insert controls for images and retain the generated media URL.
