import * as THREE from 'three';

/**
 * Initialize an animated camera from Blender camera animation data
 * @param {Object} camData - Camera animation data from JSON
 * @returns {Object} { camera, mixer, camData } - Camera, animation mixer, and data
 */
export function initAnimatedCamera(camData) {
    // Create camera with settings from Blender
    const camera = new THREE.PerspectiveCamera(
        camData.frames[0].fov,
        window.innerWidth / window.innerHeight,
        camData.near,
        camData.far
    );

    // Create animation tracks for camera position, rotation, and FOV
    const times = camData.frames.map(f => f.time);

    // Position track
    const positionValues = [];
    camData.frames.forEach(f => {
        positionValues.push(f.position.x, f.position.y, f.position.z);
    });
    const positionTrack = new THREE.VectorKeyframeTrack(
        '.position',
        times,
        positionValues
    );

    // Quaternion/Rotation track
    const quaternionValues = [];
    camData.frames.forEach(f => {
        quaternionValues.push(f.quaternion.x, f.quaternion.y, f.quaternion.z, f.quaternion.w);
    });
    const quaternionTrack = new THREE.QuaternionKeyframeTrack(
        '.quaternion',
        times,
        quaternionValues
    );

    // FOV track
    const fovValues = camData.frames.map(f => f.fov);
    const fovTrack = new THREE.NumberKeyframeTrack(
        '.fov',
        times,
        fovValues
    );

    // Create animation clip and mixer
    const clip = new THREE.AnimationClip('CameraAnimation', -1, [
        positionTrack,
        quaternionTrack,
        fovTrack
    ]);

    const mixer = new THREE.AnimationMixer(camera);
    const action = mixer.clipAction(clip);
    action.play();

    // Store camData in mixer for material updates
    mixer.userData = { camData };

    return { camera, mixer, camData };
}

/**
 * Update camera FOV and material properties based on animation time
 * @param {THREE.AnimationMixer} mixer - Camera animation mixer
 * @param {THREE.Material} material - Optional material to update with frame data
 */
export function updateCameraFOV(mixer, material = null) {
    if (!mixer || !mixer.userData.camData) return;

    const camera = mixer._root;
    const camData = mixer.userData.camData;

    // Update projection matrix when FOV changes
    camera.updateProjectionMatrix();

    // Update material properties if provided
    if (material && camData.frames.length > 0) {
        const time = mixer.time % (camData.frames[camData.frames.length - 1].time);

        // Find closest frame
        let frameData = camData.frames[0];
        for (let i = 0; i < camData.frames.length; i++) {
            if (camData.frames[i].time <= time) {
                frameData = camData.frames[i];
            } else {
                break;
            }
        }

        // Apply material properties with proper sRGB conversion
        if (frameData.color) {
            // Convert from sRGB (Blender) to linear (Three.js internal)
            material.color.setRGB(
                frameData.color.r,
                frameData.color.g,
                frameData.color.b
            ).convertSRGBToLinear();
        }

        if (frameData.roughness !== undefined) {
            material.roughness = frameData.roughness;
        }

        if (frameData.metallic !== undefined) {
            material.metalness = frameData.metallic;
        }

        if (frameData.emission) {
            // Emission is also in sRGB from Blender
            material.emissive.setRGB(
                frameData.emission.r,
                frameData.emission.g,
                frameData.emission.b
            ).convertSRGBToLinear();
        }

        if (frameData.emissionStrength !== undefined) {
            material.emissiveIntensity = frameData.emissionStrength;
        }

        if (frameData.alpha !== undefined) {
            material.opacity = frameData.alpha;
            material.transparent = frameData.alpha < 1.0;
        }

        if (frameData.normalStrength !== undefined && material.normalScale) {
            material.normalScale.set(frameData.normalStrength, frameData.normalStrength);
        }

        material.needsUpdate = true;
    }
}
