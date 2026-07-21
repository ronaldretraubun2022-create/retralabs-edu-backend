module.exports = {
  apps: [
    {
      name: 'retralabs-edu-api',
      script: 'dist/src/server.js',
      cwd: __dirname,
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      min_uptime: '10s',
      max_restarts: 10,
      max_memory_restart: '512M',
      kill_timeout: 10000,
      merge_logs: true,
      time: true,
      env_production: {
        NODE_ENV: 'production',
      },
    },
  ],
};
