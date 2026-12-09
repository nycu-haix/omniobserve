# Prototype preview (sky-server)

Fallback host for the scripted `/prototype` demo when the IIC host is unreachable.
It serves the built frontend as static files; `/` redirects to `/prototype` because
nothing else works without a backend.

Layout on `sky-server`:

- `/srv/omni-prototype/site`: contents of `frontend/dist`
- `/srv/omni-prototype/compose.yml`, `/srv/omni-prototype/nginx.conf`: this directory
- `/etc/dokploy/traefik/dynamic/omni-prototype.yml`: `traefik.yml` from this directory

Update the site:

```sh
(cd frontend && pnpm build)
rsync -a --delete frontend/dist/ sky-server:/srv/omni-prototype/site/
```

The public hostname `omni-prototype.observe.tw` must exist in the `sky-server`
Cloudflare Tunnel (service `http://localhost:80`) with a proxied CNAME to the tunnel.
The tunnel is remotely managed, so that step needs Cloudflare account access.

Remove: `docker compose -p omni-prototype down`, delete the Traefik file and
`/srv/omni-prototype`, then remove the tunnel hostname and DNS record.
