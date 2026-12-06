---
title: AWS architecture with D2
order: 8
---

# AWS architecture with D2

Customers order through the public Application Load Balancer. The café POS terminal sends orders from the on-premises network to the same EC2 service over an AWS Site-to-Site VPN. EC2 runs the ordering service in a private application subnet. RDS stores orders in a private database subnet. This logical view groups subnets by purpose across Availability Zones.

```d2
direction: right
customers: Customers
site: Little Café (on-premises) {
  style.stroke: "#087e76"
  pos: POS terminal
  router: VPN router
  pos -> router: Store LAN
}
vpc: Little Café VPC (AWS) {
  style.stroke: "#b35c00"
  gateway: Virtual private gateway
  public: Public subnets {
    alb: Load balancer {icon: /icons/aws/alb.png}
  }
  application: Private application subnets {
    ec2: Order service {icon: /icons/aws/ec2.png}
  }
  database: Private database subnets {
    rds: Orders database {icon: /icons/aws/rds.png}
  }
}
site.router <-> vpc.gateway: Site-to-Site VPN (IPsec)
vpc.gateway -> vpc.application.ec2: Private HTTPS
customers -> vpc.public.alb: HTTPS
vpc.public.alb -> vpc.application.ec2: Forward order
vpc.application.ec2 -> vpc.database.rds: SQL
```

## Try a live edit

Choose **Edit → Split**. Change the label **Order service** to **Checkout API** inside the D2 block. The preview updates while you type. Save to keep the change.

Copy the fenced block into another Markdown page to reuse the diagram. The three icon paths above are bundled with Atlas and work offline.
