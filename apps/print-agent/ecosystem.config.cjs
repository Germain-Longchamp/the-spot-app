// PM2 keeps the agent running. Installed by scripts/salon/install-mac.sh (SCRUM-42),
// started by scripts/salon/start.sh only (no boot start), with pm2-logrotate.
module.exports = {
  apps: [
    {
      name: "the-spot-print-agent",
      script: "dist/index.js",
      node_args: "--env-file=.env",
      autorestart: true,
      restart_delay: 2000,
      // Lets a print in progress finish and report before PM2 kills the agent.
      kill_timeout: 30000,
      // The event chosen by start.sh (SCRUM-76) wins over the one in .env.
      ...(process.env.EVENT_ID ? { env: { EVENT_ID: process.env.EVENT_ID } } : {}),
    },
  ],
};
