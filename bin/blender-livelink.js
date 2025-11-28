#!/usr/bin/env node

const chalk = require('chalk');
const ora = require('ora');
const fs = require('fs');
const fsPromises = require('fs').promises;
const path = require('path');
const { spawn } = require('child_process');

// Package info
const packageJson = require('../package.json');

// Helper functions
const log = {
    success: (msg) => console.log(chalk.green('✓'), msg),
    error: (msg) => console.log(chalk.red('✗'), msg),
    info: (msg) => console.log(chalk.blue('ℹ'), msg),
    warn: (msg) => console.log(chalk.yellow('⚠'), msg)
};

// Native fs-extra replacements
const ensureDir = async (dir) => {
    await fsPromises.mkdir(dir, { recursive: true });
};

const copyFile = async (src, dest) => {
    await fsPromises.copyFile(src, dest);
};

const readJSON = async (file) => {
    const data = await fsPromises.readFile(file, 'utf8');
    return JSON.parse(data);
};

const writeJSON = async (file, data) => {
    await fsPromises.writeFile(file, JSON.stringify(data, null, 2));
};

const pathExists = async (file) => {
    try {
        await fsPromises.access(file);
        return true;
    } catch {
        return false;
    }
};

// Command Handlers
async function handleInit(args) {
    const options = {
        skipMain: args.includes('--skip-main'),
        skipInstall: args.includes('--skip-install')
    };

    const spinner = ora('Setting up Blender LiveLink...').start();

    try {
        // Check for package.json
        if (!fs.existsSync('package.json')) {
            spinner.fail();
            log.error('No package.json found. Run this command in a Vite project directory.');
            process.exit(1);
        }

        const pkgJson = await readJSON('package.json');

        // Auto-install Three.js
        if (!options.skipInstall) {
            const hasThree = pkgJson.dependencies?.three || pkgJson.devDependencies?.three;

            if (!hasThree) {
                spinner.text = 'Installing Three.js...';
                await new Promise((resolve, reject) => {
                    const install = spawn('npm', ['install', 'three'], {
                        stdio: 'pipe',
                        shell: true
                    });
                    install.on('close', (code) => code === 0 ? resolve() : reject());
                });
            }
        }

        // Create Blender files
        spinner.text = 'Creating Blender integration files...';
        const blenderDir = path.join(process.cwd(), 'src', 'blender');
        await ensureDir(blenderDir);

        const templatesDir = path.join(__dirname, '..', 'lib', 'templates');
        await copyFile(path.join(templatesDir, 'BlenderCamera.js'), path.join(blenderDir, 'BlenderCamera.js'));
        await copyFile(path.join(templatesDir, 'BlenderSync.js'), path.join(blenderDir, 'BlenderSync.js'));

        const publicDir = path.join(process.cwd(), 'public');
        await ensureDir(publicDir);

        await writeJSON(path.join(publicDir, 'camera_anim.json'), {
            fps: 24,
            near: 0.1,
            far: 100,
            frames: []
        });

        // Setup main.js
        if (!options.skipMain) {
            const mainPath = path.join(process.cwd(), 'src', 'main.js');
            if (await pathExists(mainPath)) {
                await copyFile(mainPath, mainPath + '.backup');
            }
            await copyFile(path.join(templatesDir, 'main.js'), mainPath);
        }

        // Add npm scripts
        spinner.text = 'Adding npm scripts...';
        if (!pkgJson.scripts) pkgJson.scripts = {};

        pkgJson.scripts['blender:server'] = 'blender-livelink server start';

        // Modify 'dev' to run concurrently if it exists
        if (pkgJson.scripts['dev']) {
            const currentDev = pkgJson.scripts['dev'];
            // Avoid double-wrapping
            if (!currentDev.includes('blender:server')) {
                pkgJson.scripts['dev'] = `concurrently "npm run blender:server" "${currentDev.replace(/"/g, '\\"')}"`;
            }
        } else {
            // Fallback if no dev script
            pkgJson.scripts['dev'] = 'concurrently "npm run blender:server" "vite"';
        }

        await writeJSON('package.json', pkgJson);

        // Install concurrently
        await new Promise((resolve, reject) => {
            const install = spawn('npm', ['install', '-D', 'concurrently'], {
                stdio: 'pipe',
                shell: true
            });
            install.on('close', (code) => code === 0 ? resolve() : reject());
        });

        spinner.succeed();
        log.success('Blender LiveLink setup complete!');
        console.log('');
        log.info('Next steps:');
        console.log('  1. Install Blender addon: ' + chalk.cyan('blender-livelink addon'));
        console.log('  2. Run: ' + chalk.cyan('npm run blender:dev'));
        console.log('  3. In Blender, push your scene!');
        console.log('');

    } catch (error) {
        spinner.fail();
        log.error('Failed: ' + error.message);
        process.exit(1);
    }
}

function handleServer(args) {
    const action = args[0] || 'start';
    if (action === 'start') {
        const serverPath = path.join(__dirname, '..', 'lib', 'server', 'server.js');
        const serverProcess = spawn('node', [serverPath, process.cwd()], { stdio: 'inherit' });

        serverProcess.on('error', (err) => log.error('Server error: ' + err.message));
        process.on('SIGINT', () => { serverProcess.kill(); process.exit(); });
    } else {
        log.error('Unknown server action: ' + action);
    }
}

function handleAddon() {
    const addonPath = path.join(__dirname, '..', 'lib', 'blender', 'livelink_addon.py');
    log.success('Blender addon:');
    console.log(chalk.cyan(addonPath));
    console.log('');
    log.info('Install in Blender: Edit > Preferences > Add-ons > Install');
}

function showHelp() {
    console.log(`
  ${chalk.bold('Blender LiveLink')} v${packageJson.version}

  ${chalk.bold('Usage:')}
    blender-livelink <command> [options]

  ${chalk.bold('Commands:')}
    init      Initialize in current Vite project
    server    Start the server (usually run via npm script)
    addon     Get Blender addon location
    help      Show this help message
`);
}

// Main CLI Logic
const args = process.argv.slice(2);
const command = args[0];
const commandArgs = args.slice(1);

switch (command) {
    case 'init':
        handleInit(commandArgs);
        break;
    case 'server':
        handleServer(commandArgs);
        break;
    case 'addon':
        handleAddon();
        break;
    case '-v':
    case '--version':
        console.log(packageJson.version);
        break;
    default:
        showHelp();
        break;
}
