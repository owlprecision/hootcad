'use strict';

/**
 * The JSCAD companion module for Vectis physics declarations.
 *
 * A JSCAD script reaches this module as require('@codecube/vectis/jscad'):
 * the extension host resolves that name to this file when it loads a script
 * (see jscadEngine). The script declares physics while it builds geometry:
 *
 *   const { body, joint } = require('@codecube/vectis/jscad')
 *   const base = body(translate([0, 0, 5], cuboid({ size: [20, 20, 10] })),
 *                     { name: 'base', type: 'fixed' })
 *   const arm  = body(..., { name: 'arm' })
 *   joint({ type: 'revolute', bodies: ['base', 'arm'],
 *           pivot: [0, 0, 13], axis: [0, 1, 0],
 *           motor: { mode: 'position', target: 0.6 } })
 *   return [base, arm]
 *
 * body() returns its geometry unchanged, so declarations wrap construction
 * inline and the model main() returns is the model exactly as before. The
 * declarations are recorded in a registry the host drains after main() runs
 * (the __drainDeclarations / __resetDeclarations hooks at the bottom are the
 * host's, not script API); the preview then builds the simulation from the
 * collected declarations. Declaring physics never changes the geometry, the
 * parameters, or any export.
 */

const BODY_TYPES = ['dynamic', 'fixed', 'kinematic'];
const COLLIDERS = ['box', 'hull', 'mesh'];
const JOINT_TYPES = ['revolute', 'prismatic', 'spherical', 'fixed'];
const MOTOR_JOINT_TYPES = ['revolute', 'prismatic'];
const MOTOR_MODES = ['position', 'velocity'];

let declaredBodies = [];
let declaredJoints = [];
let jointSequence = 0;

function isVec3(value) {
	return Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === 'number' && Number.isFinite(n));
}

function optionalNumber(options, key, owner) {
	const value = options[key];
	if (value === undefined) {
		return undefined;
	}
	if (typeof value !== 'number' || !Number.isFinite(value)) {
		throw new Error(`vectis/jscad: ${owner} option "${key}" must be a number`);
	}
	return value;
}

/**
 * Declare a solid as a physics body. Returns the geometry unchanged.
 * options: name (required, unique), type ('dynamic' | 'fixed' | 'kinematic',
 * default 'dynamic'), collider ('box' | 'hull' | 'mesh', default 'box';
 * 'mesh' is for fixed bodies only), density, friction, restitution.
 */
function body(geometry, options = {}) {
	if (!geometry || !Array.isArray(geometry.polygons)) {
		throw new Error('vectis/jscad: body() needs a geom3 solid (an object with polygons) as its first argument');
	}
	const name = options.name;
	if (typeof name !== 'string' || name.length === 0) {
		throw new Error('vectis/jscad: body() needs a name — joints and the preview inspector refer to bodies by name');
	}
	if (declaredBodies.some((b) => b.name === name)) {
		throw new Error(`vectis/jscad: a body named "${name}" is already declared; body names must be unique`);
	}
	const type = options.type === undefined ? 'dynamic' : options.type;
	if (!BODY_TYPES.includes(type)) {
		throw new Error(`vectis/jscad: body "${name}" has unknown type "${type}" (expected one of: ${BODY_TYPES.join(', ')})`);
	}
	const collider = options.collider === undefined ? 'box' : options.collider;
	if (!COLLIDERS.includes(collider)) {
		throw new Error(`vectis/jscad: body "${name}" has unknown collider "${collider}" (expected one of: ${COLLIDERS.join(', ')})`);
	}
	if (collider === 'mesh' && type !== 'fixed') {
		throw new Error(`vectis/jscad: body "${name}" uses a mesh collider, which only a fixed body can carry — a moving mesh collider cannot spin reliably; use 'hull' for a moving part`);
	}
	declaredBodies.push({
		geometry,
		name,
		type,
		collider,
		density: optionalNumber(options, 'density', `body "${name}"`),
		friction: optionalNumber(options, 'friction', `body "${name}"`),
		restitution: optionalNumber(options, 'restitution', `body "${name}"`)
	});
	return geometry;
}

function validateMotor(motor, jointLabel, jointType) {
	if (motor === undefined) {
		return undefined;
	}
	if (!MOTOR_JOINT_TYPES.includes(jointType)) {
		throw new Error(`vectis/jscad: ${jointLabel} is a ${jointType} joint; motors exist only on revolute and prismatic joints, which have a free axis`);
	}
	if (typeof motor !== 'object' || motor === null) {
		throw new Error(`vectis/jscad: ${jointLabel} motor must be an object like { mode: 'position', target: 0.6 }`);
	}
	const mode = motor.mode === undefined ? 'position' : motor.mode;
	if (!MOTOR_MODES.includes(mode)) {
		throw new Error(`vectis/jscad: ${jointLabel} motor has unknown mode "${mode}" (expected 'position' or 'velocity')`);
	}
	if (typeof motor.target !== 'number' || !Number.isFinite(motor.target)) {
		throw new Error(`vectis/jscad: ${jointLabel} motor needs a numeric target (${mode === 'position' ? 'radians or units from the designed pose' : 'radians or units per second'})`);
	}
	return {
		mode,
		target: motor.target,
		stiffness: optionalNumber(motor, 'stiffness', `${jointLabel} motor`),
		damping: optionalNumber(motor, 'damping', `${jointLabel} motor`)
	};
}

/**
 * Declare a joint between two bodies named by an earlier body() call.
 * options: name (optional; joints are auto-named when omitted), type
 * ('revolute' | 'prismatic' | 'spherical' | 'fixed', default 'revolute'),
 * bodies ([nameA, nameB]), pivot ([x, y, z] in the model's assembled
 * coordinates; required except for 'fixed', where omitting it welds the
 * bodies centre to centre), axis ([x, y, z] in model coordinates; required
 * for 'revolute' and 'prismatic'), motor (see validateMotor).
 */
function joint(options = {}) {
	const type = options.type === undefined ? 'revolute' : options.type;
	if (!JOINT_TYPES.includes(type)) {
		throw new Error(`vectis/jscad: unknown joint type "${type}" (expected one of: ${JOINT_TYPES.join(', ')})`);
	}
	jointSequence += 1;
	const name = options.name === undefined ? `joint${jointSequence}` : options.name;
	if (typeof name !== 'string' || name.length === 0) {
		throw new Error('vectis/jscad: a joint name must be a non-empty string when given');
	}
	if (declaredJoints.some((j) => j.name === name)) {
		throw new Error(`vectis/jscad: a joint named "${name}" is already declared; joint names must be unique`);
	}
	const label = `joint "${name}"`;
	const bodies = options.bodies;
	if (!Array.isArray(bodies) || bodies.length !== 2 || bodies.some((b) => typeof b !== 'string' || b.length === 0)) {
		throw new Error(`vectis/jscad: ${label} needs bodies: ['nameA', 'nameB'] — the two body names it connects`);
	}
	if (bodies[0] === bodies[1]) {
		throw new Error(`vectis/jscad: ${label} connects body "${bodies[0]}" to itself; a joint needs two different bodies`);
	}
	let pivot = null;
	if (options.pivot !== undefined) {
		if (!isVec3(options.pivot)) {
			throw new Error(`vectis/jscad: ${label} pivot must be [x, y, z] in the model's assembled coordinates`);
		}
		pivot = [...options.pivot];
	} else if (type !== 'fixed') {
		throw new Error(`vectis/jscad: ${label} needs a pivot — the joint's point, in the model's assembled coordinates`);
	}
	let axis = null;
	if (options.axis !== undefined) {
		if (!isVec3(options.axis) || (options.axis[0] === 0 && options.axis[1] === 0 && options.axis[2] === 0)) {
			throw new Error(`vectis/jscad: ${label} axis must be a non-zero [x, y, z] direction in model coordinates`);
		}
		axis = [...options.axis];
	} else if (type === 'revolute' || type === 'prismatic') {
		throw new Error(`vectis/jscad: ${label} is a ${type} joint and needs an axis — its hinge or slide direction, in model coordinates`);
	}
	const declaration = {
		name,
		type,
		bodies: [...bodies],
		pivot,
		axis,
		motor: validateMotor(options.motor, label, type)
	};
	declaredJoints.push(declaration);
	return declaration;
}

/**
 * Host collection hook (not script API): returns the declarations recorded
 * since the last drain and clears the registry. Body entries still carry
 * their geometry object; the host binds them to the model's returned
 * geometries by identity and validates joint body references, producing
 * warnings for anything it has to drop.
 */
function __drainDeclarations() {
	const drained = { bodies: declaredBodies, joints: declaredJoints };
	declaredBodies = [];
	declaredJoints = [];
	jointSequence = 0;
	return drained;
}

/** Host collection hook (not script API): discards any recorded declarations. */
function __resetDeclarations() {
	declaredBodies = [];
	declaredJoints = [];
	jointSequence = 0;
}

module.exports = { body, joint, __drainDeclarations, __resetDeclarations };
