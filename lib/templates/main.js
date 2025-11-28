import * as THREE from 'three';
import { initBlenderScene } from './blender/BlenderSync.js';

// ========================================
// Configuration
// ========================================
const config = {
    background: 0x393939,        // Dark gray background
    enableLights: true,          // Add default lights
    enableGrid: true,            // Show grid helper
    gridSize: 10,                // Grid size
    antialias: true,             // Antialiasing
    shadows: false,              // Enable shadows (performance impact)
};

// ========================================
// Scene Setup
// ========================================
const scene = new THREE.Scene();
scene.background = new THREE.Color(config.background);

// ========================================
// Renderer (Matching Blender's Filmic!)
// ========================================
const renderer = new THREE.WebGLRenderer({
    antialias: config.antialias
});
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(window.devicePixelRatio);

// Match Blender's color management (Filmic)
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; // Closest to Blender's Filmic
renderer.toneMappingExposure = 1.0; // Match Blender's exposure

if (config.shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
}

document.body.appendChild(renderer.domElement);

// ========================================
// Lights (Optional)
// ========================================
if (config.enableLights) {
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(5, 10, 7);

    if (config.shadows) {
        dirLight.castShadow = true;
        dirLight.shadow.camera.near = 0.1;
        dirLight.shadow.camera.far = 50;
        dirLight.shadow.mapSize.width = 2048;
        dirLight.shadow.mapSize.height = 2048;
    }

    scene.add(dirLight);
}

// ========================================
// Grid Helper (Optional)
// ========================================
if (config.enableGrid) {
    const gridHelper = new THREE.GridHelper(config.gridSize, config.gridSize);
    scene.add(gridHelper);
}

// ========================================
// Load Blender Scene
// ========================================
// ========================================
// Error Handling
// ========================================
function showError(msg) {
    const div = document.createElement('div');
    div.style.position = 'fixed';
    div.style.top = '10px';
    div.style.left = '10px';
    div.style.background = 'rgba(255, 0, 0, 0.8)';
    div.style.color = 'white';
    div.style.padding = '10px';
    div.style.borderRadius = '5px';
    div.style.fontFamily = 'monospace';
    div.style.zIndex = '1000';
    div.innerText = `Error: ${msg}`;
    document.body.appendChild(div);
    console.error(msg);
}

// ========================================
// Load Blender Scene
// ========================================
let sceneName = null;
let camera, update;

try {
    const response = await fetch('/current_scene.json');
    if (response.ok) {
        const config = await response.json();
        sceneName = config.name;
    } else {
        console.warn("current_scene.json not found. Loading default.");
    }

    const result = await initBlenderScene(scene, sceneName);
    camera = result.camera;
    update = result.update;

} catch (e) {
    showError(e.message);
    // Fallback camera so scene still renders (empty)
    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.z = 5;
    update = () => { };
}

// ========================================
// Animation Loop
// ========================================
function animate() {
    requestAnimationFrame(animate);
    controls.update(); // Update OrbitControls
    update(); // Updates camera + materials + animations
    renderer.render(scene, camera);
}
animate();

// ========================================
// Handle Window Resize
// ========================================
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});

// ========================================
// Optional: Add your custom code below!
// ========================================

// Orbit Controls (Enabled by default)
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.update();

// Example: Add stats (FPS counter)
// import Stats from 'three/examples/jsm/libs/stats.module.js';
// const stats = new Stats();
// document.body.appendChild(stats.dom);
// // Then in animate(): stats.update();

// ========================================
// Adjust these if colors still don't match Blender:
// ========================================
// renderer.toneMappingExposure = 1.2;  // Increase for brighter
// renderer.toneMappingExposure = 0.8;  // Decrease for darker
