const http = require('http');
const fs = require('fs');
const fsPromises = require('fs').promises;
const path = require('path');
const chalk = require('chalk');

class BlenderLiveLinkServer {
    constructor(targetDir = process.cwd(), port = 5000) {
        this.targetDir = targetDir;
        this.port = port;
        this.blenderDir = path.join(targetDir, 'src', 'blender');
        this.publicDir = path.join(targetDir, 'public');
    }

    async handleRequest(req, res) {
        // CORS headers
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Target-Name');

        // Handle preflight
        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            res.end();
            return;
        }

        // Health check
        if (req.method === 'GET' && (req.url === '/' || req.url === '/health')) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
                status: 'running',
                message: 'Blender LiveLink Server (Node.js)',
                version: '1.0.2',
                targetDirectory: this.targetDir
            }, null, 2));
            return;
        }

        const targetName = req.headers['x-target-name'] || 'Scene';
        const safeName = targetName.replace(/[^a-zA-Z0-9_-]/g, '');

        // Save camera data
        if (req.method === 'POST' && req.url === '/save-camera') {
            const filePath = path.join(this.publicDir, `${safeName}_camera.json`);
            await this.saveData(req, res, filePath, `Camera (${safeName})`);
            return;
        }

        // Save model
        if (req.method === 'POST' && req.url === '/save-model') {
            const filePath = path.join(this.publicDir, `${safeName}.glb`);
            await this.saveData(req, res, filePath, `Model (${safeName})`);

            // Generate JS file and inject import
            await this.generateSceneFile(safeName);
            return;
        }

        // 404
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Endpoint not found');
    }

    async saveData(req, res, filePath, label) {
        try {
            const chunks = [];

            req.on('data', chunk => chunks.push(chunk));

            req.on('end', async () => {
                const data = Buffer.concat(chunks);

                // Ensure directory exists
                await fsPromises.mkdir(path.dirname(filePath), { recursive: true });

                // Save file
                await fsPromises.writeFile(filePath, data);

                const sizeMB = (data.length / (1024 * 1024)).toFixed(2);
                console.log(`✓ ${label} saved: ${filePath} (${sizeMB} MB)`);

                res.writeHead(200, { 'Content-Type': 'text/plain' });
                res.end(`${label} saved successfully`);
            });

            req.on('error', (err) => {
                console.error(`✗ Error saving ${label}:`, err.message);
                res.writeHead(500, { 'Content-Type': 'text/plain' });
                res.end(err.message);
            });

        } catch (error) {
            console.error(`✗ Error saving ${label}:`, error.message);
            res.writeHead(500, { 'Content-Type': 'text/plain' });
            res.end(error.message);
        }
    }

    async generateSceneFile(sceneName) {
        const jsFileName = `${sceneName}.js`;
        const jsFilePath = path.join(this.blenderDir, jsFileName);

        // Template for the scene file
        const template = `import { initBlenderScene } from './BlenderSync.js';

export async function init${sceneName}(scene) {
    return await initBlenderScene(scene, '${sceneName}');
}`;

        try {
            // Update current_scene.json FIRST (to avoid race condition with HMR)
            await this.updateCurrentSceneConfig(sceneName);

            // Write the JS file (this triggers HMR)
            await fsPromises.writeFile(jsFilePath, template);
            console.log(`✓ Generated: ${jsFilePath}`);

        } catch (err) {
            console.error('Error generating scene file:', err);
        }
    }

    async updateCurrentSceneConfig(sceneName) {
        const configPath = path.join(this.publicDir, 'current_scene.json');
        const config = {
            name: sceneName,
            lastUpdated: new Date().toISOString()
        };

        try {
            await fsPromises.writeFile(configPath, JSON.stringify(config, null, 2));
            console.log(`✓ Updated current_scene.json: ${sceneName}`);
        } catch (err) {
            console.error('Error updating current_scene.json:', err);
        }
    }

    start() {
        const server = http.createServer((req, res) => {
            this.handleRequest(req, res).catch(err => {
                console.error('Request error:', err);
                res.writeHead(500);
                res.end('Internal server error');
            });
        });

        server.on('error', (e) => {
            if (e.code === 'EADDRINUSE') {
                console.log(`Port ${this.port} is in use. Checking for existing server...`);

                // Try to connect to the existing server
                const req = http.get(`http://localhost:${this.port}/health`, (res) => {
                    let data = '';
                    res.on('data', chunk => data += chunk);
                    res.on('end', () => {
                        try {
                            const info = JSON.parse(data);
                            if (info.message === 'Blender LiveLink Server (Node.js)') {
                                console.log(chalk.green('✓ Found active LiveLink server.'));
                                console.log('  Using existing instance on port ' + this.port);
                                console.log('  Press Ctrl+C to stop the client (server will remain active).');

                                // Keep this process alive so concurrently doesn't complain
                                setInterval(() => { }, 1000 * 60 * 60);
                            } else {
                                console.error(chalk.red(`✗ Port ${this.port} is in use by an unknown service.`));
                                process.exit(1);
                            }
                        } catch (err) {
                            console.error(chalk.red(`✗ Port ${this.port} is in use and returned invalid data.`));
                            process.exit(1);
                        }
                    });
                });

                req.on('error', (err) => {
                    console.error(chalk.red(`✗ Port ${this.port} is in use and unreachable: ${err.message}`));
                    process.exit(1);
                });

                return;
            }

            console.error('Server error:', e);
            process.exit(1);
        });

        server.listen(this.port, () => {
            console.log('='.repeat(50));
            console.log('  Blender LiveLink Server (Node.js)');
            console.log('='.repeat(50));
            console.log(`Port: ${this.port}`);
            console.log(`Target: ${this.targetDir}`);
            console.log('='.repeat(50));
            console.log('Server running. Press Ctrl+C to stop.');
            console.log();
        });

        // Graceful shutdown
        process.on('SIGINT', () => {
            console.log('\n\nServer stopped.');
            process.exit(0);
        });

        return server;
    }
}

// CLI usage
if (require.main === module) {
    const targetDir = process.argv[2] || process.cwd();
    const server = new BlenderLiveLinkServer(targetDir);
    server.start();
}

module.exports = BlenderLiveLinkServer;
