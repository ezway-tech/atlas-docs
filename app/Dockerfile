FROM node:22-alpine AS build
WORKDIR /app
COPY app/package*.json ./
RUN npm ci
COPY app/ .
COPY app/src/library /core
RUN mkdir /core/node_modules && cp -R /app/node_modules/ignore /core/node_modules/
COPY scripts /scripts
COPY guides /guides
COPY examples/agent /examples/agent
COPY README.md AGENTS.md /
COPY CHANGELOG.md /
ENV ATLAS_CORE_PATH=/core/index.mjs ATLAS_DOCS_MIGRATE_YES=1
RUN npm run build
RUN node /scripts/build/prepare-agent-kit.mjs /agent-kit
FROM node:22-alpine
RUN apk add --no-cache libreoffice openjdk17-jre graphviz curl && curl -fsSL https://repo.maven.apache.org/maven2/net/sourceforge/plantuml/plantuml/1.2025.4/plantuml-1.2025.4.jar -o /opt/plantuml.jar
ENV ATLAS_PLANTUML_JAR=/opt/plantuml.jar
WORKDIR /app
ENV NODE_ENV=production \
    ATLAS_DOCS_INSTALL=docker \
    ATLAS_DOCS_LIBRARIES_DIR=/libraries \
    ATLAS_LIBRARIES_ROOT=/libraries \
    ATLAS_DOCS_REGISTRY_DIR=/atlas-registry \
    ATLAS_DOCS_ALLOWED_ROOTS=/libraries \
    ATLAS_AGENT_KIT=/app/agent-kit \
    ATLAS_SEED_DEMO=/app/scripts/seed-demo.mjs \
    ATLAS_DEMO_ROOT=/examples/little-cafe \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    ATLAS_CORE_PATH=/app/core/index.mjs \
    ATLAS_DOCS_MIGRATE_YES=1 \
    ATLAS_DOCS_UPGRADE_BACKUP_DIR=/upgrade-backups
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /scripts/setup/bootstrap.mjs ./scripts/bootstrap.mjs
COPY --from=build /scripts/setup/seed-demo.mjs ./scripts/seed-demo.mjs
COPY --from=build /scripts/setup/docker-entrypoint.mjs ./scripts/docker-entrypoint.mjs
COPY --from=build /scripts/setup/docker-vault-backups.mjs ./scripts/docker-vault-backups.mjs
COPY --from=build /core ./core
COPY --from=build /app/src/cli/commands/secret*.mjs ./cli/commands/
RUN ln -s /app/core /app/library && printf '%s\n' '#!/usr/bin/env node' 'if(process.argv[2]!=="secret")throw Error("Use atlas-docs secret --help");' 'import("/app/scripts/docker-vault-backups.mjs").then(m=>m.configureVaultBackups({migrate:false})).then(()=>import("/app/cli/commands/secret.mjs")).then(m=>m.runSecret(process.argv.slice(3))).catch(e=>{console.error(e.message);process.exitCode=1})' > /usr/local/bin/atlas-docs && chmod +x /usr/local/bin/atlas-docs
COPY --from=build /agent-kit ./agent-kit
COPY examples/little-cafe /examples/little-cafe
# IPC graceful stop: app drain hook preferred; fallback exit if hook never loaded.
RUN node -e "const fs=require('fs');const p='server.js';const s=fs.readFileSync(p,'utf8');if(!s.includes('atlas:shutdown'))fs.writeFileSync(p,\"if(process.send){process.on('disconnect',()=>process.exit(0));process.on('message',m=>{if(m==='atlas:shutdown')setTimeout(()=>process.exit(1),10000).unref?.();})}\\n\"+s);"
RUN mkdir -p /vault-backups /upgrade-backups /libraries /atlas-registry \
  && chown -R node:node /vault-backups /upgrade-backups /libraries /atlas-registry /app /examples/little-cafe
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","scripts/docker-entrypoint.mjs"]
