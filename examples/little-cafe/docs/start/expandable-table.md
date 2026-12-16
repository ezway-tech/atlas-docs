---
title: Expandable Table
description: Open details and edit individual rows or several records together.
order: 5
---

Select ITSM to see its link and account. Choose **Edit** to change a field, or **Edit rows** to make several changes before saving. These examples use fictional data. Password fields start empty. Choose a secret from your project to store a reference.

## Application Directory

```expandable-table
{
  "title": "Application Directory",
  "columns": [
    {
      "id": "c0",
      "name": "System",
      "type": "text",
      "detail": false
    },
    {
      "id": "c1",
      "name": "Module",
      "type": "text",
      "detail": false
    },
    {
      "id": "c2",
      "name": "Description",
      "type": "text",
      "detail": false
    },
    {
      "id": "c3",
      "name": "Link",
      "type": "url",
      "detail": true
    },
    {
      "id": "c4",
      "name": "Account",
      "type": "text",
      "detail": true
    },
    {
      "id": "c5",
      "name": "Password",
      "type": "secret",
      "detail": true
    },
    {
      "id": "c6",
      "name": "Notes",
      "type": "notes",
      "detail": true
    }
  ],
  "rows": [
    {
      "id": "r0",
      "cells": {
        "c0": "HR Portal",
        "c1": "People",
        "c2": "Staff directory",
        "c3": "https://hr.example.com",
        "c4": "demo-hr",
        "c5": "",
        "c6": "Employee profile"
      }
    },
    {
      "id": "r1",
      "cells": {
        "c0": "ITSM",
        "c1": "Service Catalog",
        "c2": "IT requests",
        "c3": "https://itsm.example.com",
        "c4": "demo-user",
        "c5": "",
        "c6": "Submit tickets here."
      }
    },
    {
      "id": "r2",
      "cells": {
        "c0": "Email",
        "c1": "Inbox",
        "c2": "Team mail",
        "c3": "https://mail.example.com",
        "c4": "demo-mail",
        "c5": "",
        "c6": "Shared mailbox"
      }
    },
    {
      "id": "r3",
      "cells": {
        "c0": "CRM",
        "c1": "Contacts",
        "c2": "Customer records",
        "c3": "https://crm.example.com",
        "c4": "demo-sales",
        "c5": "",
        "c6": "Training environment"
      }
    }
  ]
}
```

## Server Inventory

```expandable-table
{
  "title": "Server Inventory",
  "columns": [
    {
      "id": "c0",
      "name": "Server",
      "type": "text",
      "detail": false
    },
    {
      "id": "c1",
      "name": "Environment",
      "type": "text",
      "detail": false
    },
    {
      "id": "c2",
      "name": "CPU cores",
      "type": "number",
      "detail": false
    },
    {
      "id": "c3",
      "name": "IP address",
      "type": "text",
      "detail": true
    },
    {
      "id": "c4",
      "name": "Notes",
      "type": "notes",
      "detail": true
    }
  ],
  "rows": [
    {
      "id": "r0",
      "cells": {
        "c0": "cafe-web",
        "c1": "Production",
        "c2": "4",
        "c3": "192.0.2.10",
        "c4": "Public menu"
      }
    },
    {
      "id": "r1",
      "cells": {
        "c0": "cafe-db",
        "c1": "Staging",
        "c2": "8",
        "c3": "192.0.2.20",
        "c4": "Training data"
      }
    },
    {
      "id": "r2",
      "cells": {
        "c0": "cafe-test",
        "c1": "Development",
        "c2": "2",
        "c3": "192.0.2.30",
        "c4": "Integration tests"
      }
    }
  ]
}
```

## Equipment Management

```expandable-table
{
  "title": "Equipment Management",
  "columns": [
    {
      "id": "c0",
      "name": "Equipment",
      "type": "text",
      "detail": false
    },
    {
      "id": "c1",
      "name": "Owner",
      "type": "text",
      "detail": false
    },
    {
      "id": "c2",
      "name": "Status",
      "type": "text",
      "detail": false
    },
    {
      "id": "c3",
      "name": "Asset tag",
      "type": "text",
      "detail": true
    },
    {
      "id": "c4",
      "name": "Notes",
      "type": "notes",
      "detail": true
    }
  ],
  "rows": [
    {
      "id": "r0",
      "cells": {
        "c0": "Tablet",
        "c1": "Mia",
        "c2": "In use",
        "c3": "CA-01",
        "c4": "Front counter"
      }
    },
    {
      "id": "r1",
      "cells": {
        "c0": "Receipt printer",
        "c1": "Alex",
        "c2": "Available",
        "c3": "CA-02",
        "c4": "Spare printer"
      }
    },
    {
      "id": "r2",
      "cells": {
        "c0": "Laptop",
        "c1": "Sam",
        "c2": "Maintenance",
        "c3": "CA-03",
        "c4": "Battery replacement"
      }
    }
  ]
}
```
