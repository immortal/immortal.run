+++
title = "Examples"
description = "Copy-pasteable, schema-validated version 2 service definitions, multi-service stacks, hooks, logging pipelines, and CLI workflows."
sort_by = "weight"
template = "docs.html"
[extra]
eyebrow = "Examples"
+++

Every YAML example in this section follows Immortal's strict `version: 2` schema: explicit `---` document markers, exact `command` argv arrays without implicit shell parsing, typed numeric and boolean fields, and explicit rotation units.

Validate any definition offline before deploying it, or preview an entire directory plan without touching runtime state:

```sh
immortal --config /etc/immortal/api.yml --check-config
immortaldir --once --dry-run /etc/immortal
```

Every example page here is plain Markdown — if you have a production-tested definition or recipe to share, pull requests to [immortal.run](https://github.com/immortal/immortal.run) are welcome.
