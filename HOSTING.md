# Hosting your own resurviv server
Looking to host your own resurviv server to mess around or play against friends? This is the place for you.

## Prerequisites
Before diving into the setup instructions, make sure you have the correct tools for the job. Hosting a dedicated resurviv server requires two things:
 * SSH access to a VPS (or some other form of dedicated hosting)
 * The ability to open ports on said machine

You can find cheap VPS hosts at [Ionos](https://www.ionos.com/), [A2 Hosting](https://www.a2hosting.com), or [Vultr](https://www.vultr.com/).

**NOTE:** I am not endorsing or recommending any of the following hosts, they are just a few I have found people to use.

If you accept the risk, you can host a dedicated server on your home network. However, you will need to [port forward](https://en.wikipedia.org/wiki/Port_forwarding) the necessary ports via your router for others to access your server. Do not do this unless you understand what you are doing. Previous Linux knowledge required.

## Setup
This tutorial is written assuming you are using [Ubuntu 20.04](https://ubuntu.com/). Follow accordingly based on the distribution you are using.

### Logging into the machine 
If you bought a VPS (or other form of hosting) from a hosting company, then these credentials should be accessible via their dashboard. Typically, they will consist of three things:
 * **IP:** The IP of your server.
 * **Username** The username (usually root), to log in with.
 * **Password:** The password to log in with.

Optionally, if your VPS provides SSH access on a different port, that will also be listed.

Open a terminal (Command Prompt for Windows) and write the following command:
```sh
ssh username@host
```
replacing username and host with your username and host.

If you have a custom SSH port (not 22), then use this instead:
```sh
ssh username@host -p port
```
additionally replacing port with the custom SSH port provided.

After writing this command, hit enter. You will be prompted for a password.

For security reasons, you cannot view your password as you type it. Type in the password, and hit enter.

If you see a notice notifying you of the machine you have just logged into, congratulations! You have succesfully SSH'd into your server.

### Dependencies
[resurviv](https://github.com/NAMERIO/resurviv.git) requires a few dependencies:
 * [Git](https://git-scm.com)
 * [NGINX](https://nginx.org)
 * [Node.js](https://nodejs.org)
 * [pnpm](https://pnpm.io)
 * [PostgreSQL](https://www.postgresql.org)

If you are logged in as root, start by making sure sudo is installed:
```sh
apt -y install sudo
```

Then install git and nginx with the following command.
```sh
sudo apt -y install git nginx
```

To install Node.js, install the appropriate package from your distro, or for Ubuntu:
```sh
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - &&\
sudo apt-get install -y nodejs
```

And finally, install pnpm:
```sh
npm i -g pnpm
```

### Database support (optional)

IF you want to have accounts, leaderboards and IP bans, you will have to install and set-up PostgreSQL database

```sh
sudo apt install -y postgresql
sudo systemctl enable --now postgresql
sudo -u postgres createuser survev
sudo -u postgres createdb survev -O survev
```


### Building source
Next, move into `/opt`, clone the repository and traverse into it:
```sh
cd /opt
git clone https://github.com/NAMERIO/resurviv.git
cd resurviv
```

Run the initial setup script, this will prompt questions and generate a `survev-config.hjson` file.
If you want to view the config documentation look at configType.ts file

```sh
pnpm survev-setup
```

Build the client & server:
```sh
pnpm build
```

### Setting up NGINX
We will now setup NGINX to serve the client and API server.
If you are only hosting a game server you can skip this.

Make sure the build directory has the proper permissions:
```sh
sudo chown -R www-data:www-data /opt/resurviv/client/dist
```

First, remove the default file:
```sh
sudo unlink /etc/nginx/sites-enabled/default
sudo rm /etc/nginx/sites-available/default
```

Create a new file:
```sh
nano /etc/nginx/sites-available/resurviv.conf
```

And populate it with the following content:
```nginx
server {
    listen 80 default_server;
    listen [::]:80 default_server;

    server_name _;

    # Static files cache
    location ~* \.(js|css|jpg|jpeg|png|gif|js|css|ico|svg)$ {
        expires 1y;
        etag off;
        if_modified_since off;
        add_header Cache-Control "public, no-transform";
        root /opt/survev/client/dist;
    }

    location ~* \.(html)$ {
        etag on;
        add_header Cache-Control "no-cache";
        root /opt/survev/client/dist;
    }

    # Client build
    location / {
        root /opt/resurviv/client/dist;
    }

    # API server
    location /api {
        proxy_http_version 1.1;

        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Host $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Host $http_host;

        proxy_pass "http://127.0.0.1:8000";
    }

    location /private {
        proxy_http_version 1.1;

        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Host $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Host $http_host;

        proxy_pass "http://127.0.0.1:8000";
    }

    # Team WebSocket server
    location /team_v2 {
        proxy_http_version 1.1;

        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Host $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Host $http_host;

        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "Upgrade";

        proxy_pass "http://127.0.0.1:8000";
        proxy_redirect off;
    }
}
```

Save the file using `Ctrl + X`, and press `Y` to confirm the file name.

To enable the configuration:
```sh
sudo ln -s /etc/nginx/sites-available/resurviv.conf /etc/nginx/sites-enabled/resurviv.conf
sudo systemctl restart nginx
```

### Running the game and API server

Next, we will create systemd unit files for the Game and API server.
which will ensure our application starts at boot and won't terminate if we end our SSH session:
If you are only hosting a game server, skip the API server part.

```sh
sudo nano /etc/systemd/system/resurviv-game.service
```

And populate it with the following content:
```ini
[Unit]
Description=resurviv dedicated game server.

[Service]
Type=simple
WorkingDirectory=/opt/resurviv/server
ExecStart=/usr/bin/pnpm start:game
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Save the file using `Ctrl + X`, and press `Y` to confirm the file name.

Enable the unit:
```sh
sudo systemctl enable --now resurviv-game
```

Now do the same for the API server if applicable:

```sh
sudo nano /etc/systemd/system/resurviv-api.service
```

And populate it with the following content:
```ini
[Unit]
Description=resurviv dedicated API server.

[Service]
Type=simple
WorkingDirectory=/opt/resurviv/server
ExecStart=/usr/bin/pnpm start:api
Restart=on-failure

[Install]
WantedBy=multi-user.target
```
Save the file using `Ctrl + X`, and press `Y` to confirm the file name.

Enable the unit:
```sh
sudo systemctl enable --now resurviv-api
```

If you've done everything correctly, you should be able to access the server at `http://youriphere` (ex: `http://1.1.1.1`).

### Bot setup (optional)

Create a systemd unit file for the Bot

```sh
sudo nano /etc/systemd/system/survev-bot.service
```

populate it with

```sh
[Unit]
Description=survev bot.

[Service]
Type=simple
WorkingDirectory=/opt/survev/bot
ExecStart=/usr/bin/pnpm start
Restart=on-failure

[Install]
WantedBy=multi-user.target
```

Save and enable the unit:

```sh
sudo systemctl enable --now survev-bot
```

### Electron setup (optional)

Set the production website URL in `electron/src/main.ts`.

Update the version in `electron/package.json`, then commit and push the changes:

```sh
git add electron client .github/workflows/electron-release.yml package.json pnpm-lock.yaml pnpm-workspace.yaml
git commit -m "release: desktop app"
git push origin master
```

Create and push a tag matching the Electron version:

```sh
git tag desktop-v0.1.0
git push origin desktop-v0.1.0
```

Wait for the **Electron Release** workflow in GitHub Actions to finish. Then update
the production client to show the download buttons:

```sh
cd /opt/resurviv
git pull --ff-only
pnpm install --frozen-lockfile
pnpm build
sudo systemctl reload nginx
```

### WebTransport (optional, experimental)

Game servers can offer WebTransport (HTTP/3 over UDP) next to the normal WebSocket connection. It holds up much better than WebSocket when packets are lost. Browsers without WebTransport support, and any client whose WebTransport connection fails, keep using WebSocket, and both kinds of players can be in the same match. It is off by default.

WebTransport does not go through NGINX or Cloudflare. Browsers connect straight to the game server over UDP, so you need:
 * A UDP port open on the game server (default `8001`).
 * A hostname that points directly at the game server. If your game server hostname is proxied by Cloudflare (orange cloud), add a separate **DNS only** A record for it, for example `wt-na.example.com`. This makes the server's IP public. Only add an A record: the listener is IPv4 (`host: 0.0.0.0`).
 * A valid TLS certificate for that hostname.

Open the UDP port, and also open it in your VPS provider's firewall if it has one:
```sh
sudo ufw allow 8001/udp
```

Get a certificate. With the NGINX setup above, certbot can answer the challenge from the client build folder:
```sh
sudo apt -y install certbot
sudo certbot certonly --webroot -w /opt/resurviv/client/dist -d wt-na.example.com
```
On a game-only server without NGINX, use `--standalone` instead of `--webroot -w ...` (port 80 must be open).

Add this to `survev-config.hjson` on the game server:
```hjson
netcode: {
    webTransport: {
        enabled: true
        port: 8001
        publicHost: wt-na.example.com
        certFile: /etc/letsencrypt/live/wt-na.example.com/fullchain.pem
        keyFile: /etc/letsencrypt/live/wt-na.example.com/privkey.pem
        rolloutPercent: 100
    }
}
```
 * `publicHost` is the hostname sent to clients. Leave it out if the game server's normal address already points straight at the server.
 * `certFile` and `keyFile` default to `gameServer.ssl`. The game server reads them at startup, so it needs read access to them (the systemd unit above runs as root).
 * `rolloutPercent` is the share of joins that are offered WebTransport.

Install, build and restart:
```sh
cd /opt/resurviv
pnpm install
pnpm build
sudo systemctl restart resurviv-game
journalctl -u resurviv-game -n 100 | grep WebTransport
```

You should see `WebTransport (HTTP/3, UDP) listening on 0.0.0.0:8001`. `pnpm install` downloads a prebuilt native module for WebTransport. If the server can't load it, the log says `failed to load @fails-components/webtransport` and the server keeps running WebSocket only.

To check it works, join a game with `?netstats=1` in the URL, or press `Ctrl + Shift + N` in game. The overlay shows `transport WebTransport (QUIC)`. Add `?transport=websocket` or `?transport=webtransport` to the URL to force one transport.

Try it on a test server first, then roll it out to players by lowering `rolloutPercent` (for example `10`) and raising it over time.

Certbot renews the certificate automatically, but the game server only reads it at startup. Restart the game server some time in the 30 days after each renewal; your next deploy is enough. If the certificate expires, WebTransport connections fail and clients fall back to WebSocket.

To turn WebTransport off, set `enabled: false` and restart the game server. Everyone then uses WebSocket.

Other `netcode` settings (see `configType.ts`):
 * `congestion.enabled` (default `true`) also affects WebSocket players. When a client can't keep up, the server pauses its updates and sends a full resync once it has caught up. Set it to `false` to get the old WebSocket behaviour back.
 * `lagCompensation.enabled` (default `false`) checks bullet hits against where players were on the shooter's screen, up to `maxRewindMs` back. Test it in real fights before turning it on.
