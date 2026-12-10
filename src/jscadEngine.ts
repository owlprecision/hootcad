import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { createRequire } from 'module';
import * as vm from 'vm';

function getErrorMessage(error: unknown): string {
    if (error && typeof error === 'object' && 'message' in error && typeof (error as any).message === 'string') {
        return (error as any).message;
    }
    return String(error);
}

function getErrorStack(error: unknown): string | undefined {
    if (error && typeof error === 'object' && 'stack' in error && typeof (error as any).stack === 'string') {
        return (error as any).stack;
    }
    return undefined;
}

/**
 * The Vectis JSCAD companion module: a script declares physics with
 * require('@codecube/vectis/jscad') (the body/joint calls in src/vectisJscad.js).
 * The module ships inside the extension for this version and the host resolves
 * the name to it here; scripts and the host share one module instance through
 * Node's require cache, which is how the host drains the declarations a
 * script's main() recorded.
 */
export const VECTIS_JSCAD_MODULE_NAME = '@codecube/vectis/jscad';
export const PHYSICS_MODULE_NAME = 'hootcad/physics';

function loadVectisJscadCompanion(): any {
    // Use eval to get the real Node.js require (bypasses webpack)
    const nodeRequire = eval('require');
    return nodeRequire(path.join(__dirname, '..', 'src', 'physics.js'));
}

function loadJscadModuleFromFile(filePath: string, outputChannel: vscode.OutputChannel): any {
    // Use eval to get the real Node.js require (bypasses webpack)
    const nodeRequire = eval('require');

    // Create a require function from the extension's context so it can find @jscad modules
    const extensionRequire = createRequire(path.join(__dirname, '..', 'package.json'));

    // Read the file content
    const fileContent = fs.readFileSync(filePath, 'utf8');

    // Create a custom require that tries both the file's directory and extension's node_modules
    const customRequire = (moduleName: string) => {
        // The Vectis physics-declaration companion ships with the extension.
        if (moduleName === PHYSICS_MODULE_NAME || moduleName === VECTIS_JSCAD_MODULE_NAME) {
            return loadVectisJscadCompanion();
        }
        // Handle relative requires (./ or ../)
        if (moduleName.startsWith('./') || moduleName.startsWith('../')) {
            const resolvedPath = path.resolve(dirname, moduleName);
            // If it's a .jscad file, load it recursively
            if (resolvedPath.endsWith('.jscad')) {
                return loadJscadModuleFromFile(resolvedPath, outputChannel);
            }
            // Otherwise use standard Node require
            return nodeRequire(resolvedPath);
        }
        
        try {
            // First try to require from the file's directory / Node resolution
            return nodeRequire(moduleName);
        } catch (e) {
            // Fallback to extension's node_modules
            return extensionRequire(moduleName);
        }
    };

    const module = { exports: {} as any };
    const dirname = path.dirname(filePath);

    // Execute the JSCAD file in a VM context with filename so stack traces show real locations.
    const context = vm.createContext({
        require: customRequire,
        module,
        exports: module.exports,
        __filename: filePath,
        __dirname: dirname,
        console
    });

    const script = new vm.Script(fileContent, { filename: filePath });
    script.runInContext(context);

    return module.exports;
}

export interface JscadEntrypoint {
    filePath: string;
    source: 'package.json' | 'index.jscad' | 'active-editor';
}

export interface ResolveJscadEntrypointOptions {
    /**
     * Overrides the workspace root folder for entrypoint resolution.
     * When omitted, uses VS Code's current workspace.
     */
    workspaceRoot?: string;

    /**
     * Overrides the active editor file path used for the final fallback.
     * When omitted, uses VS Code's active editor.
     */
    activeEditorFilePath?: string | null;
}

export interface ParameterDefinition {
    name: string;
    type: 'number' | 'float' | 'int' | 'slider' | 'text' | 'checkbox' | 'choice' | 'color' | 'date' | 'email' | 'password' | 'url';
    initial?: any;
    caption?: string;
    // For number/int/slider
    min?: number;
    max?: number;
    step?: number;
    // For checkbox
    checked?: boolean;
    // For choice
    values?: any[];
    captions?: string[];
}

/**
 * Resolves the JSCAD entrypoint using the following priority:
 * 1. Workspace package.json "main" field (if it's a .jscad file)
 * 2. Workspace index.jscad
 * 3. Active editor .jscad file
 * 4. Error if none found
 */
export function resolveJscadEntrypoint(): JscadEntrypoint | null {
    return resolveJscadEntrypointWithOptions({});
}

/**
 * Internal implementation with injectable inputs for testing.
 */
export function resolveJscadEntrypointWithOptions(options: ResolveJscadEntrypointOptions): JscadEntrypoint | null {
    const workspaceRoot = options.workspaceRoot ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!workspaceRoot) {
        // No workspace, try active editor
        return resolveFromActiveEditor(options.activeEditorFilePath);
    }

    // 1. Check package.json main field
    const packageJsonPath = path.join(workspaceRoot, 'package.json');
    if (fs.existsSync(packageJsonPath)) {
        try {
            const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
            if (packageJson.main && typeof packageJson.main === 'string') {
                const mainPath = path.resolve(workspaceRoot, packageJson.main);
                if (mainPath.endsWith('.jscad') && fs.existsSync(mainPath)) {
                    return {
                        filePath: mainPath,
                        source: 'package.json'
                    };
                }
            }
        } catch (error) {
            // Invalid package.json, continue to next option
        }
    }

    // 2. Check for index.jscad at workspace root
    const indexJscadPath = path.join(workspaceRoot, 'index.jscad');
    if (fs.existsSync(indexJscadPath)) {
        return {
            filePath: indexJscadPath,
            source: 'index.jscad'
        };
    }

    // 3. Fallback to active editor
    return resolveFromActiveEditor(options.activeEditorFilePath);
}

function resolveFromActiveEditor(activeEditorFilePath?: string | null): JscadEntrypoint | null {
    const editorFilePath = activeEditorFilePath ?? vscode.window.activeTextEditor?.document.fileName;
    if (editorFilePath && editorFilePath.endsWith('.jscad')) {
        return {
            filePath: editorFilePath,
            source: 'active-editor'
        };
    }
    return null;
}

/**
 * Gets parameter definitions from a JSCAD file
 */
export async function getParameterDefinitions(filePath: string, outputChannel: vscode.OutputChannel): Promise<ParameterDefinition[]> {
    try {
        outputChannel.appendLine(`Getting parameter definitions from: ${filePath}`);

        const jscadModule = loadJscadModuleFromFile(filePath, outputChannel) as any;

        // Check if getParameterDefinitions function exists
        if (jscadModule.getParameterDefinitions && typeof jscadModule.getParameterDefinitions === 'function') {
            const definitions = jscadModule.getParameterDefinitions();
            outputChannel.appendLine(`Found ${definitions.length} parameter definition(s)`);
            return definitions;
        }

        // No parameter definitions
        outputChannel.appendLine('No parameter definitions found');
        return [];
    } catch (error) {
        const errorMessage = getErrorMessage(error);
        outputChannel.appendLine(`Error getting parameter definitions: ${errorMessage}`);
        // Return empty array on error
        return [];
    }
}

/** A physics body declaration collected from a script, bound to its geometry's index in the render payload. */
export interface PhysicsBodyDeclaration {
    entityIndex: number;
    name: string;
    type: 'dynamic' | 'fixed' | 'kinematic';
    collider: 'box' | 'hull' | 'mesh';
    density?: number;
    friction?: number;
    restitution?: number;
}

/** A physics joint declaration collected from a script; pivots and axes are in the model's assembled coordinates. */
export interface PhysicsJointDeclaration {
    name: string;
    type: 'revolute' | 'prismatic' | 'spherical' | 'fixed';
    bodies: [string, string];
    pivot: [number, number, number] | null;
    axis: [number, number, number] | null;
    motor?: { mode: 'position' | 'velocity'; target: number; stiffness?: number; damping?: number };
}

/**
 * The physics a script declared, as plain data for the render payload.
 * Null (not an empty object) when the script declared nothing, so the
 * preview can tell "no declared physics" from "declared, with warnings".
 */
export interface PhysicsDeclarations {
    bodies: PhysicsBodyDeclaration[];
    joints: PhysicsJointDeclaration[];
    warnings: string[];
}

/**
 * Binds the declarations the companion module recorded during main() to the
 * geometries main() returned, by object identity. A declared geometry that
 * was not returned is not collected; a joint naming an uncollected body is
 * dropped; both are reported as warnings rather than failing the render.
 */
function collectPhysicsDeclarations(geometries: any[], outputChannel: vscode.OutputChannel): PhysicsDeclarations | null {
    const companion = loadVectisJscadCompanion();
    const drained = companion.__drainDeclarations() as { bodies: any[]; joints: any[] };
    if (drained.bodies.length === 0 && drained.joints.length === 0) {
        return null;
    }

    const warnings: string[] = [];
    const bodies: PhysicsBodyDeclaration[] = [];
    const collectedNames = new Set<string>();
    for (const declared of drained.bodies) {
        const entityIndex = geometries.indexOf(declared.geometry);
        if (entityIndex === -1) {
            warnings.push(`Declared body "${declared.name}" was not returned by main(); it was not collected.`);
            continue;
        }
        const bodyDeclaration: PhysicsBodyDeclaration = {
            entityIndex,
            name: declared.name,
            type: declared.type,
            collider: declared.collider
        };
        if (declared.density !== undefined) {
            bodyDeclaration.density = declared.density;
        }
        if (declared.friction !== undefined) {
            bodyDeclaration.friction = declared.friction;
        }
        if (declared.restitution !== undefined) {
            bodyDeclaration.restitution = declared.restitution;
        }
        bodies.push(bodyDeclaration);
        collectedNames.add(declared.name);
    }

    const joints: PhysicsJointDeclaration[] = [];
    for (const declared of drained.joints) {
        const [nameA, nameB] = declared.bodies as [string, string];
        if (!collectedNames.has(nameA) || !collectedNames.has(nameB)) {
            const missing = [nameA, nameB].filter((n) => !collectedNames.has(n)).join('", "');
            warnings.push(`Joint "${declared.name}" was dropped: body "${missing}" was not collected.`);
            continue;
        }
        const jointDeclaration: PhysicsJointDeclaration = {
            name: declared.name,
            type: declared.type,
            bodies: [nameA, nameB],
            pivot: declared.pivot,
            axis: declared.axis
        };
        if (declared.motor !== undefined) {
            jointDeclaration.motor = declared.motor;
        }
        joints.push(jointDeclaration);
    }

    outputChannel.appendLine(
        `Collected physics declarations: ${bodies.length} body(ies), ${joints.length} joint(s)` +
        (warnings.length > 0 ? `, ${warnings.length} warning(s)` : '')
    );
    for (const warning of warnings) {
        outputChannel.appendLine(`  Warning: ${warning}`);
    }
    return { bodies, joints, warnings };
}

/**
 * Executes a JSCAD file and returns renderer-ready entities
 */
export async function executeJscadFile(filePath: string, outputChannel: vscode.OutputChannel, params?: Record<string, any>): Promise<any[]> {
    const { entities } = await executeJscadFileFull(filePath, outputChannel, params);
    return entities;
}

/**
 * Executes a JSCAD file and returns the renderer-ready entities plus the
 * physics declarations the script made (null when it declared none).
 */
export async function executeJscadFileFull(filePath: string, outputChannel: vscode.OutputChannel, params?: Record<string, any>): Promise<{ entities: any[]; physics: PhysicsDeclarations | null }> {
    // Create a require function from the extension's context so it can find @jscad modules
    const extensionRequire = createRequire(path.join(__dirname, '..', 'package.json'));

    try {
        outputChannel.appendLine(`Executing JSCAD file: ${filePath}`);

        const jscadModule = loadJscadModuleFromFile(filePath, outputChannel) as any;

        // Check if main function exists
        if (!jscadModule.main || typeof jscadModule.main !== 'function') {
            throw new Error('JSCAD file must export a main() function');
        }

        // Physics declarations count only when recorded during main(); clear
        // anything a module load left behind before running it.
        loadVectisJscadCompanion().__resetDeclarations();

        // Execute main with provided parameters or empty object
        const mainParams = params || {};
        const result = jscadModule.main(mainParams);

        outputChannel.appendLine('JSCAD main() executed successfully');

        // Ensure result is an array
        const geometries = Array.isArray(result) ? result : [result];

        // Collect the physics declarations main() recorded, bound to the
        // returned geometries by identity.
        const physics = collectPhysicsDeclarations(geometries, outputChannel);

        outputChannel.appendLine(`Executed JSCAD main() - returned ${geometries.length} geometry object(s)`);
        
        // Serialize geometries for webview
        // We return raw JSCAD geometries (geom3/geom2) and let the webview handle conversion to Three.js
        const serializedGeometries = geometries.map((geom: any, i: number) => {
            // Detect geometry type
            const hasPolygons = geom && Array.isArray(geom.polygons);
            const hasSides = geom && Array.isArray(geom.sides);
            
            if (hasPolygons) {
                // geom3 (3D solid)
                outputChannel.appendLine(`  [${i}] geom3 with ${geom.polygons.length} polygons`);
                
                return {
                    type: 'geom3',
                    polygons: geom.polygons,
                    transforms: geom.transforms,
                    color: geom.color
                };
            } else if (hasSides) {
                // geom2 (2D path)
                outputChannel.appendLine(`  [${i}] geom2 with ${geom.sides.length} sides`);
                
                return {
                    type: 'geom2',
                    sides: geom.sides,
                    transforms: geom.transforms,
                    color: geom.color
                };
            } else {
                outputChannel.appendLine(`  [${i}] Unknown geometry type - keys: ${Object.keys(geom).join(', ')}`);
                return {
                    type: 'unknown',
                    data: geom
                };
            }
        });

        return { entities: serializedGeometries, physics };
    } catch (error) {
        const errorMessage = getErrorMessage(error);
        outputChannel.appendLine(`Error executing JSCAD file: ${errorMessage}`);
        const stack = getErrorStack(error);
        if (stack) {
            outputChannel.appendLine(stack);
        }
        throw error;
    }
}
