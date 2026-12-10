/**
 * Physics simulation for the HootCAD preview, built on Vectis
 * (@codecube/vectis). Two modes: the drop-and-settle mode and declared mode.
 *
 * Two modes, chosen by what the script did:
 *
 * - Free mode (no declarations): one dynamic body per geom3 mesh, with a
 *   cuboid collider taken from the mesh's world-axis-aligned bounding box
 *   in the preview's Y-up stage frame. The model drops, stacks, and settles.
 * - Declared mode (the script declared physics through
 *   require('@codecube/vectis/jscad')): exactly the declared bodies enter
 *   the world, with their declared types and colliders, joined by the
 *   declared joints, with declared motors engaged. Undeclared solids are
 *   not simulated. Joint pivots and axes arrive in the model's assembled
 *   coordinates and are mapped into the stage frame through the
 *   presentation group's world transform.
 *
 * In both modes bodies live in stage (world) space; the meshes live inside
 * the preview's turned, scaled presentation group, so each body is bound to
 * a plain proxy object (the library's duck-typed sync target) and this
 * module maps the proxy's world pose back onto the mesh every step, through
 * the group's static transform. Simulation is preview state only: it never
 * touches the JSCAD model, its parameters, or its exports.
 */

import { createPhysicsWorld, shapeFromGeometry } from '@codecube/vectis';

/**
 * The collider rule over raw geom3 polygons, in whatever frame the polygons
 * are expressed: the bounding box's center and half extents. Exported for
 * tests.
 */
export function colliderFromPolygons(polygons) {
	const min = [Infinity, Infinity, Infinity];
	const max = [-Infinity, -Infinity, -Infinity];
	for (const polygon of polygons) {
		for (const vertex of polygon.vertices) {
			for (let i = 0; i < 3; i++) {
				if (vertex[i] < min[i]) {
					min[i] = vertex[i];
				}
				if (vertex[i] > max[i]) {
					max[i] = vertex[i];
				}
			}
		}
	}
	return {
		center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
		halfExtents: [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2]
	};
}

function makeSyncProxy(THREE) {
	// THREE.Vector3 and THREE.Quaternion both expose the set(x, y, z[, w])
	// shape the physics library's sync writes through.
	return {
		position: new THREE.Vector3(),
		quaternion: new THREE.Quaternion()
	};
}

/**
 * The mesh's vertices in its body's frame: world (stage) positions relative
 * to the body's spawn centre, which is the frame the body's collider lives
 * in. Computed once at spawn, while the mesh still sits at its designed
 * pose; a reset reuses these points rather than re-reading a moved mesh.
 */
function bodyFramePoints(THREE, mesh, center) {
	const attribute = mesh.geometry?.attributes?.position;
	if (!attribute) {
		return null;
	}
	const vertex = new THREE.Vector3();
	const points = new Float32Array(attribute.count * 3);
	for (let i = 0; i < attribute.count; i++) {
		vertex.fromBufferAttribute(attribute, i).applyMatrix4(mesh.matrixWorld);
		points[i * 3] = vertex.x - center.x;
		points[i * 3 + 1] = vertex.y - center.y;
		points[i * 3 + 2] = vertex.z - center.z;
	}
	return points;
}

function declaredShape(part) {
	const declaration = part.declaration;
	if (!declaration || declaration.collider === 'box') {
		return {
			kind: 'cuboid',
			halfExtents: {
				x: Math.max(part.halfExtents.x, 0.001),
				y: Math.max(part.halfExtents.y, 0.001),
				z: Math.max(part.halfExtents.z, 0.001)
			}
		};
	}
	// 'hull' and 'mesh' colliders come from the solid's own geometry,
	// through the library's geometry-derived shapes.
	return shapeFromGeometry(
		{ positions: part.shapePoints },
		declaration.collider === 'hull' ? 'convexHull' : 'trimesh'
	);
}

function declaredMotorOption(motor) {
	if (!motor) {
		return undefined;
	}
	const option = {};
	if (motor.mode === 'velocity') {
		option.targetVelocity = motor.target;
	} else {
		option.targetPosition = motor.target;
	}
	if (motor.stiffness !== undefined) {
		option.stiffness = motor.stiffness;
	}
	if (motor.damping !== undefined) {
		option.damping = motor.damping;
	}
	return option;
}

/**
 * Build a simulation over the given geom3 meshes (already staged: their
 * world matrices must be current). Without options.declared, this is the
 * free drop-and-settle mode. With options.declared = { parts, joints } —
 * parts pairing a mesh with its collected body declaration, joints the
 * collected joint declarations in model coordinates — this is declared
 * mode, and `meshes` is ignored (the parts name their own meshes).
 *
 * Returns an object with step(dt), reset(), dispose(), bodyCount, mode,
 * and (declared mode) jointNames, setJointMotor(name, override), and
 * stopJointMotor(name) for session overrides from the inspector. The floor
 * is one fixed cuboid whose top sits at options.floorY (default 0, the
 * stage floor the model rests on).
 */
export async function createPreviewSimulation(THREE, meshes, options = {}) {
	const floorY = typeof options.floorY === 'number' ? options.floorY : 0;
	const declared = options.declared || null;
	const parts = [];
	const jointsByName = new Map();
	let world = null;
	let disposed = false;

	function addJointHandles(fresh) {
		if (!declared) {
			return;
		}
		const byName = new Map(parts.map((part) => [part.declaration.name, part]));
		// All meshes share one presentation group; its world transform maps
		// the model's assembled coordinates into the stage frame the bodies
		// live in. Pivots map as points, axes as directions.
		const group = parts.length > 0 ? parts[0].mesh.parent : null;
		for (const jointDecl of declared.joints) {
			const partA = byName.get(jointDecl.bodies[0]);
			const partB = byName.get(jointDecl.bodies[1]);
			if (!partA || !partB || !group) {
				continue;
			}
			let anchorA = { x: 0, y: 0, z: 0 };
			let anchorB = { x: 0, y: 0, z: 0 };
			let axis;
			if (jointDecl.pivot) {
				const pivotStage = group.localToWorld(new THREE.Vector3(jointDecl.pivot[0], jointDecl.pivot[1], jointDecl.pivot[2]));
				anchorA = {
					x: pivotStage.x - partA.center.x,
					y: pivotStage.y - partA.center.y,
					z: pivotStage.z - partA.center.z
				};
				anchorB = {
					x: pivotStage.x - partB.center.x,
					y: pivotStage.y - partB.center.y,
					z: pivotStage.z - partB.center.z
				};
			}
			if (jointDecl.axis) {
				const axisStage = new THREE.Vector3(jointDecl.axis[0], jointDecl.axis[1], jointDecl.axis[2])
					.transformDirection(group.matrixWorld);
				axis = { x: axisStage.x, y: axisStage.y, z: axisStage.z };
			}
			const handle = fresh.addJoint({
				type: jointDecl.type,
				bodyA: partA.body,
				bodyB: partB.body,
				anchorA,
				anchorB,
				axis,
				motor: declaredMotorOption(jointDecl.motor)
			});
			jointsByName.set(jointDecl.name, { handle, declaration: jointDecl });
		}
	}

	async function buildWorld() {
		const fresh = await createPhysicsWorld({ gravity: { x: 0, y: -9.81, z: 0 } });
		fresh.addBody({
			type: 'fixed',
			shape: { kind: 'cuboid', halfExtents: { x: 25, y: 0.5, z: 25 } },
			position: { x: 0, y: floorY - 0.5, z: 0 }
		});
		for (const part of parts) {
			part.proxy = makeSyncProxy(THREE);
			const declaration = part.declaration;
			part.body = fresh.addBody({
				type: declaration ? declaration.type : 'dynamic',
				shape: declaredShape(part),
				density: declaration?.density,
				friction: declaration?.friction,
				restitution: declaration?.restitution,
				position: { x: part.center.x, y: part.center.y, z: part.center.z },
				object: part.proxy
			});
		}
		jointsByName.clear();
		addJointHandles(fresh);
		return fresh;
	}

	function applyPart(part) {
		// The body's pose is the bounding-box center's pose in stage space.
		// The mesh's own origin sits at a fixed offset from that center,
		// rotated by the body's rotation since spawn.
		const bodyQuat = part.proxy.quaternion;
		const offset = part.meshWorldPosition.clone().sub(part.center).applyQuaternion(bodyQuat);
		const targetPosition = part.proxy.position.clone().add(offset);
		const targetQuat = bodyQuat.clone().multiply(part.meshWorldQuaternion);
		const parent = part.mesh.parent;
		if (parent) {
			part.mesh.position.copy(parent.worldToLocal(targetPosition));
			const parentQuat = parent.getWorldQuaternion(new THREE.Quaternion());
			part.mesh.quaternion.copy(parentQuat.invert().multiply(targetQuat));
		} else {
			part.mesh.position.copy(targetPosition);
			part.mesh.quaternion.copy(targetQuat);
		}
	}

	const partSources = declared
		? declared.parts.map((part) => ({ mesh: part.mesh, declaration: part.declaration }))
		: (meshes || []).map((mesh) => ({ mesh, declaration: null }));
	for (const source of partSources) {
		const mesh = source.mesh;
		mesh.updateWorldMatrix(true, false);
		const box = new THREE.Box3().setFromObject(mesh);
		if (box.isEmpty()) {
			continue;
		}
		const center = box.getCenter(new THREE.Vector3());
		const size = box.getSize(new THREE.Vector3());
		const part = {
			mesh,
			declaration: source.declaration,
			center,
			halfExtents: size.multiplyScalar(0.5),
			meshWorldPosition: mesh.getWorldPosition(new THREE.Vector3()),
			meshWorldQuaternion: mesh.getWorldQuaternion(new THREE.Quaternion()),
			shapePoints: null,
			proxy: null,
			body: null
		};
		if (part.declaration && part.declaration.collider !== 'box') {
			part.shapePoints = bodyFramePoints(THREE, mesh, center);
		}
		parts.push(part);
	}

	world = await buildWorld();
	// Place every mesh exactly at its designed pose before the first step.
	for (const part of parts) {
		part.proxy.position.copy(part.center);
		part.proxy.quaternion.identity();
		applyPart(part);
	}

	return {
		get bodyCount() {
			return parts.length;
		},
		get mode() {
			return declared ? 'declared' : 'free';
		},
		get jointNames() {
			return [...jointsByName.keys()];
		},
		/**
		 * Session override from the inspector: drive a declared motor at a
		 * new mode/target, with the gains the script declared. Never writes
		 * back to the script; a reset restores the declared settings.
		 */
		setJointMotor(name, override) {
			const joint = jointsByName.get(name);
			if (!joint || disposed || !world) {
				return false;
			}
			const declaredMotor = joint.declaration.motor || {};
			if (override.mode === 'velocity') {
				joint.handle.setMotorVelocity(override.target);
			} else {
				joint.handle.setMotorPosition(override.target, {
					stiffness: declaredMotor.stiffness,
					damping: declaredMotor.damping
				});
			}
			return true;
		},
		/** Session override: release a declared motor until reset or re-apply. */
		stopJointMotor(name) {
			const joint = jointsByName.get(name);
			if (!joint || disposed || !world) {
				return false;
			}
			joint.handle.stopMotor();
			return true;
		},
		step(dt) {
			if (disposed || !world) {
				return;
			}
			world.step(dt);
			for (const part of parts) {
				applyPart(part);
			}
		},
		async reset() {
			if (disposed) {
				return;
			}
			// The library's body API has no rotation reset, so a reset is a
			// rebuild: a fresh world with every body back at its spawn pose
			// and zero velocity, joints reconnected, motors back at their
			// declared settings, and session overrides cleared. The meshes
			// never leave their group.
			world.dispose();
			world = null;
			const fresh = await buildWorld();
			if (disposed) {
				fresh.dispose();
				return;
			}
			world = fresh;
			for (const part of parts) {
				part.proxy.position.copy(part.center);
				part.proxy.quaternion.identity();
				applyPart(part);
			}
		},
		dispose() {
			disposed = true;
			if (world) {
				world.dispose();
				world = null;
			}
		}
	};
}
