bl_info = {
    "name": "Three.js Live Link",
    "author": "Satyam Kumar",
    "version": (1, 0, 0),
    "blender": (2, 80, 0),
    "location": "View3D > Sidebar > Live Link",
    "description": "Push camera and objects to Three.js",
    "category": "Development",
}

import bpy
import json
import urllib.request
import math
from mathutils import Matrix
from bpy_extras.io_utils import ExportHelper

def get_camera_data(scene, camera):
    # Rounding helper
    def r(val, prec=5):
        return round(val, prec)

    data = {
        "fps": scene.render.fps,
        "near": camera.data.clip_start,
        "far": camera.data.clip_end,
        "frames": []
    }
    
    # Coordinate conversion matrix: Blender (Z-up) -> Three.js (Y-up)
    # Rotate -90 degrees around X axis
    conversion_matrix = Matrix.Rotation(math.radians(-90), 4, 'X')
    
    # Determine frame range
    start = scene.frame_start
    end = scene.frame_end
    
    # Try to get range from animation data if available
    if camera.animation_data and camera.animation_data.action:
        action_range = camera.animation_data.action.frame_range
        # Use the action range if it's valid, otherwise stick to scene range
        if action_range[1] > action_range[0]:
            start = int(action_range[0])
            end = int(action_range[1])
            
    # Ensure we have at least 2 frames for animation, or just 1 if it's a still
    if start == end:
        # If start and end are same, maybe user wants just this frame?
        # But for animation we usually want a range. 
        # Let's just respect what we found, but log it.
        print(f"Exporting single frame: {start}")
    else:
        print(f"Exporting range: {start} to {end}")

    # Get active object and its material
    obj = bpy.context.view_layer.objects.active
    mat_nodes = {}
    
    if obj and obj.active_material and obj.active_material.use_nodes:
        for node in obj.active_material.node_tree.nodes:
            if node.type == 'BSDF_PRINCIPLED':
                # Map standard inputs
                # Note: Blender 4.0+ renamed 'Emission' to 'Emission Color'
                inputs = node.inputs
                
                if 'Base Color' in inputs and not inputs['Base Color'].is_linked:
                    mat_nodes['color'] = inputs['Base Color']
                
                if 'Roughness' in inputs and not inputs['Roughness'].is_linked:
                    mat_nodes['roughness'] = inputs['Roughness']
                
                if 'Metallic' in inputs and not inputs['Metallic'].is_linked:
                    mat_nodes['metallic'] = inputs['Metallic']
                
                if 'Emission Color' in inputs and not inputs['Emission Color'].is_linked:
                    mat_nodes['emission'] = inputs['Emission Color']
                elif 'Emission' in inputs and not inputs['Emission'].is_linked:
                    mat_nodes['emission'] = inputs['Emission']
                    
                if 'Emission Strength' in inputs and not inputs['Emission Strength'].is_linked:
                    mat_nodes['emission_strength'] = inputs['Emission Strength']
                
                if 'Alpha' in inputs and not inputs['Alpha'].is_linked:
                    mat_nodes['alpha'] = inputs['Alpha']
                
                # Check for Normal Map Strength
                if 'Normal' in inputs and inputs['Normal'].is_linked:
                    link = inputs['Normal'].links[0]
                    if link.from_node.type == 'NORMAL_MAP':
                        if 'Strength' in link.from_node.inputs and not link.from_node.inputs['Strength'].is_linked:
                            mat_nodes['normal_strength'] = link.from_node.inputs['Strength']
                break

    for f in range(start, end + 1):
        scene.frame_set(f)
        
        # Get camera matrix in world space
        mat = camera.matrix_world.copy()
        
        # Transform the matrix to Y-up space
        mat_converted = conversion_matrix @ mat
        
        loc = mat_converted.to_translation()
        rot = mat_converted.to_quaternion()
        
        # Calculate Vertical FOV
        if hasattr(camera.data, 'angle_y'):
            fov = math.degrees(camera.data.angle_y)
        else:
            # Fallback calculation
            aspect = scene.render.resolution_y / scene.render.resolution_x
            fov = math.degrees(2 * math.atan(math.tan(camera.data.angle / 2) * aspect))

        # Get Material Props
        # Initialize to None so we don't overwrite if not present/linked
        color = None
        roughness = None
        metallic = None
        emission = None
        emission_strength = None
        alpha = None
        normal_strength = None

        if 'color' in mat_nodes:
            c = mat_nodes['color'].default_value
            color = {"r": r(c[0]), "g": r(c[1]), "b": r(c[2])}
            
        if 'roughness' in mat_nodes:
            roughness = r(mat_nodes['roughness'].default_value)
            
        if 'metallic' in mat_nodes:
            metallic = r(mat_nodes['metallic'].default_value)
            
        if 'emission' in mat_nodes:
            e = mat_nodes['emission'].default_value
            emission = {"r": r(e[0]), "g": r(e[1]), "b": r(e[2])}
            
        if 'emission_strength' in mat_nodes:
            emission_strength = r(mat_nodes['emission_strength'].default_value)
            
        if 'alpha' in mat_nodes:
            alpha = r(mat_nodes['alpha'].default_value)
            
        if 'normal_strength' in mat_nodes:
            normal_strength = r(mat_nodes['normal_strength'].default_value)

        frame_data = {
            "time": r((f - start) / scene.render.fps),
            "fov": r(fov),
            "position": {"x": r(loc.x), "y": r(loc.y), "z": r(loc.z)},
            "quaternion": {"x": r(rot.x), "y": r(rot.y), "z": r(rot.z), "w": r(rot.w)}
        }
        
        # Only add material props if they exist (not None)
        if color: frame_data["color"] = color
        if roughness is not None: frame_data["roughness"] = roughness
        if metallic is not None: frame_data["metallic"] = metallic
        if emission: frame_data["emission"] = emission
        if emission_strength is not None: frame_data["emissionStrength"] = emission_strength
        if alpha is not None: frame_data["alpha"] = alpha
        if normal_strength is not None: frame_data["normalStrength"] = normal_strength

        data["frames"].append(frame_data)
        
    return data

class LiveLinkPushOperator(bpy.types.Operator):
    """Push Camera Animation to VS Code Server"""
    bl_idname = "livelink.push"
    bl_label = "Push to VS Code"
    
    def execute(self, context):
        scene = context.scene
        camera = scene.camera
        target_name = scene.livelink_target_name
        
        if not camera:
            self.report({'ERROR'}, "No active camera found")
            return {'CANCELLED'}
            
        # 1. Push Camera Data
        try:
            data = get_camera_data(scene, camera)
            json_data = json.dumps(data).encode('utf-8')
            
            url = "http://localhost:5000/save-camera"
            req = urllib.request.Request(url, data=json_data, method='POST')
            req.add_header('Content-Type', 'application/json')
            req.add_header('X-Target-Name', target_name) # Send target name
        
            with urllib.request.urlopen(req) as response:
                if response.status == 200:
                    self.report({'INFO'}, "Camera data pushed successfully")
                else:
                    self.report({'ERROR'}, f"Failed to send camera data: {response.status}")
        except Exception as e:
            self.report({'ERROR'}, f"Failed to send data: {str(e)}")
            return {'CANCELLED'}

        # 2. Push Model Data
        self.push_model(context, target_name)
            
        return {'FINISHED'}

    def push_model(self, context, target_name):
        # Export active object to temp GLB
        import tempfile
        import os
        
        # Create a temp file
        fd, temp_path = tempfile.mkstemp(suffix=".glb")
        os.close(fd)
        
        try:
            # Ensure we are in Object Mode
            if bpy.context.object and bpy.context.object.mode != 'OBJECT':
                bpy.ops.object.mode_set(mode='OBJECT')
            
            # Show all collections and unhide all objects
            for collection in bpy.data.collections:
                collection.hide_viewport = False
                collection.hide_render = False
                
            # Always export ALL mesh objects in the scene
            bpy.ops.object.select_all(action='DESELECT')
            mesh_count = 0
            mesh_names = []
            
            # Get the active view layer
            view_layer = bpy.context.view_layer
            
            for obj in bpy.context.scene.objects:
                # Skip rig widgets (WGT-*) and other non-exportable objects
                if obj.name.startswith('WGT-'):
                    continue
                
                # Only export mesh objects
                if obj.type == 'MESH':
                    # Check if object is in the current view layer
                    if obj.name not in view_layer.objects:
                        print(f"  Skipping {obj.name} (not in view layer)")
                        continue
                    
                    try:
                        # Unhide the object
                        obj.hide_viewport = False
                        obj.hide_render = False
                        obj.hide_set(False)
                        # Select it for export
                        obj.select_set(True)
                        mesh_count += 1
                        mesh_names.append(obj.name)
                    except Exception as e:
                        print(f"  Could not select {obj.name}: {e}")
                        continue
            
            if mesh_count == 0:
                self.report({'WARNING'}, f"No mesh objects found in scene!")
                return
            
            print(f"Exporting {mesh_count} mesh(es) to browser:")
            for name in mesh_names:
                print(f"  - {name}")

            # Export selected objects
            bpy.ops.export_scene.gltf(
                filepath=temp_path,
                use_selection=True, 
                export_format='GLB',
                export_cameras=False,
                export_lights=False,
                export_apply=True,
                export_animations=True,
                export_bake_animation=True
            )
            
            # Read the file
            with open(temp_path, 'rb') as f:
                glb_data = f.read()
                
            # Send to server
            url = "http://localhost:5000/save-model"
            req = urllib.request.Request(url, data=glb_data, method='POST')
            req.add_header('Content-Type', 'application/octet-stream')
            req.add_header('X-Target-Name', target_name) # Send target name
            
            with urllib.request.urlopen(req) as response:
                if response.status == 200:
                    self.report({'INFO'}, f"Model '{target_name}' pushed successfully")
                else:
                    self.report({'ERROR'}, f"Failed to push model: {response.status}")
                    
        except Exception as e:
            self.report({'ERROR'}, f"Error pushing model: {str(e)}")
        finally:
            # Cleanup
            if os.path.exists(temp_path):
                os.remove(temp_path)

class LiveLinkExportOperator(bpy.types.Operator, ExportHelper):
    """Export Camera Animation to JSON File"""
    bl_idname = "livelink.export"
    bl_label = "Export Camera JSON"
    filename_ext = ".json"
    
    filter_glob: bpy.props.StringProperty(
        default="*.json",
        options={'HIDDEN'},
        maxlen=255,
    )

    def execute(self, context):
        scene = context.scene
        camera = scene.camera
        
        if not camera:
            self.report({'ERROR'}, "No active camera found")
            return {'CANCELLED'}
            
        try:
            data = get_camera_data(scene, camera)
            
            with open(self.filepath, 'w', encoding='utf-8') as f:
                json.dump(data, f, indent=4)
                
            self.report({'INFO'}, f"Camera data exported to {self.filepath}")
            
        except Exception as e:
            self.report({'ERROR'}, f"Failed to export data: {str(e)}")
            return {'CANCELLED'}
            
        return {'FINISHED'}

class LiveLinkPanel(bpy.types.Panel):
    """Creates a Panel in the Object properties window"""
    bl_label = "Three.js Live Link"
    bl_idname = "VIEW3D_PT_livelink"
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    bl_category = "Live Link"

    def draw(self, context):
        layout = self.layout
        scene = context.scene

        col = layout.column(align=True)
        col.prop(scene, "livelink_target_name", text="Scene Name")
        col.separator()
        col.operator("livelink.push", icon='IMPORT', text=f"Push '{scene.livelink_target_name}'")
        col.operator("livelink.export", icon='EXPORT')

def register():
    bpy.utils.register_class(LiveLinkPushOperator)
    bpy.utils.register_class(LiveLinkExportOperator)
    bpy.utils.register_class(LiveLinkPanel)
    
    # Register scene property
    bpy.types.Scene.livelink_target_name = bpy.props.StringProperty(
        name="Target Name",
        description="Name of the scene/file to export",
        default="Scene"
    )

def unregister():
    bpy.utils.unregister_class(LiveLinkPanel)
    bpy.utils.unregister_class(LiveLinkExportOperator)
    bpy.utils.unregister_class(LiveLinkPushOperator)
    
    # Unregister scene property
    del bpy.types.Scene.livelink_target_name

if __name__ == "__main__":
    register()
