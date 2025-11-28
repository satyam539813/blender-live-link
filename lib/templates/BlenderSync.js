import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { initAnimatedCamera, updateCameraFOV } from './BlenderCamera.js';

/**
 * Initialize a Blender scene with optional project name for multi-file support
 * @param {THREE.Scene} scene - Your Three.js scene
 * @param {string} projectName - Optional project name (e.g., 'Level1')
 * @returns {Object} { camera, mixer, update } - Camera, mixer, and update function
 */
export async function initBlenderScene(scene, projectName = null) {
    // Determine file paths based on project name
    const cameraDataPath = projectName
        ? `/${projectName}_camera.json`
        : '/camera_anim.json';

    const modelPath = projectName
        ? `/${projectName}.glb`
        : '/scene.glb';

    console.log('Loading Blender project:', projectName || 'default');
    console.log('  Camera data:', cameraDataPath);
    console.log('  Model:', modelPath);

    // Load camera data dynamically with cache busting for live updates!
    let cameraAnimData;
    try {
        const response = await fetch(cameraDataPath + '?t=' + Date.now());
        if (!response.ok) throw new Error(response.statusText);
        cameraAnimData = await response.json();
        console.log('✓ Loaded camera animation data');
    } catch (error) {
        console.warn('Could not load camera data:', error.message);
        // Provide default camera data
        cameraAnimData = {
            fps: 24,
            near: 0.1,
            far: 100,
            frames: [{
                time: 0,
                position: { x: 0, y: 5, z: 10 },
                quaternion: { x: 0, y: 0, z: 0, w: 1 },
                fov: 50
            }]
        };
    }

    // Initialize camera with Blender animation
    const { camera, mixer, camData } = initAnimatedCamera(cameraAnimData);

    // Store materials and model mixer
    let activeMaterials = [];
    let modelMixer = null;

    // Load 3D model from Blender
    const loader = new GLTFLoader();

    try {
        const gltf = await new Promise((resolve, reject) => {
            loader.load(
                modelPath + '?t=' + Date.now(), // Cache busting
                resolve,
                undefined,
                reject
            );
        });

        scene.add(gltf.scene);

        gltf.scene.traverse((child) => {
            if (child.isMesh) {
                // Clone material so each mesh has its own instance!
                child.material = child.material.clone();
                child.material.transparent = true; // Enable alpha animation

                activeMaterials.push({
                    name: child.name,
                    material: child.material
                });
            }
        });

        // Play GLTF animations if present
        if (gltf.animations && gltf.animations.length > 0) {
            modelMixer = new THREE.AnimationMixer(gltf.scene);
            gltf.animations.forEach((clip) => {
                modelMixer.clipAction(clip).play();
            });
        }

    } catch (error) {
        console.warn('Could not load model:', error.message);
        console.info('Push from Blender to generate the model');
    }

    // Create unified update function
    const clock = new THREE.Clock();

    function update() {
        const delta = clock.getDelta();

        // Update camera animation and materials
        if (mixer) {
            mixer.update(delta);

            // Update materials if available
            if (activeMaterials.length > 0) {
                activeMaterials.forEach(item => {
                    // Update only the active object's material
                    if (item.name === camData.activeObjectName || !camData.activeObjectName) {
                        updateCameraFOV(mixer, item.material);
                    }
                });
            } else {
                updateCameraFOV(mixer, null);
            }
        }

        // Update model animations
        if (modelMixer) {
            modelMixer.update(delta);
        }
    }

    return {
        camera,
        mixer,
        update
    };
}

/**
 * Simple helper to add orbit controls
 * @param {THREE.Camera} camera - The camera
 * @param {HTMLElement} domElement - The renderer's DOM element
 * @returns {OrbitControls} - The controls instance
 */
export async function addOrbitControls(camera, domElement) {
    const { OrbitControls } = await import('three/examples/jsm/controls/OrbitControls.js');
    const controls = new OrbitControls(camera, domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    return controls;
}
