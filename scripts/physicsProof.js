import assert from 'node:assert/strict';
import * as THREE from 'three';
import { convertGeom3ToBufferGeometry } from '../src/webview/converter.js';
import { createPreviewSimulation } from '../src/webview/physicsSim.js';

export function verifyAssembly({ entities, physics }) {
	assert.equal(entities.length, 13);
	assert.ok(entities.every(entity => entity.type === 'geom3' && entity.polygons.length > 0));
	assert.equal(physics.bodies.length, 13);
	assert.deepEqual(physics.warnings, []);
	assert.equal(physics.joints.length, 12);
	assert.equal(physics.joints.filter(joint => joint.type === 'fixed').length, 10);
	assert.deepEqual(physics.joints.filter(joint => joint.motor).map(joint => [
		joint.name, joint.bodies, joint.motor.mode, joint.motor.target
	]), [
		['shoulder', ['base', 'arm'], 'position', -0.6],
		['tip', ['arm', 'wheel'], 'velocity', 2]
	]);
	const held = new Set(physics.bodies.filter(body => body.type === 'fixed').map(body => body.name));
	while (true) {
		const previous = held.size;
		for (const joint of physics.joints) {
			if (held.has(joint.bodies[0])) held.add(joint.bodies[1]);
		}
		if (previous === held.size) break;
	}
	assert.equal(held.size, physics.bodies.length, 'Every moving part has a path to the fixed base');
}

export async function proveMovement({ entities, physics }) {
	const group = new THREE.Group();
	group.rotation.x = -Math.PI / 2;
	group.scale.setScalar(10 / 90);
	const meshes = entities.map(entity => {
		const mesh = new THREE.Mesh(convertGeom3ToBufferGeometry(entity, THREE));
		new THREE.Matrix4().fromArray(entity.transforms).decompose(mesh.position, mesh.quaternion, mesh.scale);
		group.add(mesh);
		return mesh;
	});
	group.updateMatrixWorld(true);
	const bounds = new THREE.Box3().setFromObject(group);
	const center = bounds.getCenter(new THREE.Vector3());
	const size = bounds.getSize(new THREE.Vector3());
	const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1000);
	const distance = Math.max(Math.max(size.x, size.y, size.z) * 0.9,
		size.length() / 2 / Math.sin(THREE.MathUtils.degToRad(75) / 2) * 1.02);
	camera.position.copy(center).add(new THREE.Vector3(0.62, 0.5, 0.62).normalize().multiplyScalar(distance));
	camera.lookAt(center);
	camera.updateMatrixWorld(true);
	const simulation = await createPreviewSimulation(THREE, [], {
		declared: {
			parts: physics.bodies.map(declaration => ({ mesh: meshes[declaration.entityIndex], declaration })),
			joints: physics.joints
		}
	});
	try {
		const poses = meshes.map(mesh => ({ position: mesh.position.clone(), quaternion: mesh.quaternion.clone() }));
		const armIndex = physics.bodies.find(body => body.name === 'arm').entityIndex;
		const wheelIndex = physics.bodies.find(body => body.name === 'wheel').entityIndex;
		const arm = meshes[armIndex];
		const wheel = meshes[wheelIndex];
		let highestProjection = -Infinity;
		const checkFrame = () => {
			group.updateMatrixWorld(true);
			for (const mesh of meshes) {
				const attribute = mesh.geometry.attributes.position;
				const point = new THREE.Vector3();
				for (let i = 0; i < attribute.count; i++) {
					point.fromBufferAttribute(attribute, i).applyMatrix4(mesh.matrixWorld).project(camera);
					highestProjection = Math.max(highestProjection, point.y);
				}
			}
			assert.ok(highestProjection < 0.95, `Raised arm must clear the top of the initial frame: ${highestProjection}`);
		};
		checkFrame();
		for (let i = 0; i < 600; i++) simulation.step(1 / 60);
		checkFrame();
		const armRotation = poses[armIndex].quaternion.clone().invert().multiply(arm.quaternion);
		const armAngle = THREE.MathUtils.euclideanModulo(2 * Math.atan2(armRotation.y, armRotation.w) + Math.PI, 2 * Math.PI) - Math.PI;
		const wheelRelative = arm.quaternion.clone().invert().multiply(wheel.quaternion);
		const target = physics.joints.find(joint => joint.name === 'shoulder').motor.target;
		assert.ok(Math.abs(armAngle - target) < 0.12, `Arm must reach ${target} radians, got ${armAngle}`);
		const wheelBefore = wheelRelative.clone();
		for (let i = 0; i < 30; i++) simulation.step(1 / 60);
		wheelRelative.copy(arm.quaternion).invert().multiply(wheel.quaternion);
		const wheelTravel = wheelBefore.angleTo(wheelRelative);
		assert.ok(wheelTravel > 0.6 && wheelTravel < 1.4, `Tip must spin at 2 rad/s, target ${target}, half-second travel ${wheelTravel}, rotation ${wheelRelative.toArray()}`);
		for (const joint of physics.joints.filter(joint => joint.type === 'fixed')) {
			const [a, b] = joint.bodies.map(name => physics.bodies.find(body => body.name === name).entityIndex);
			const designed = poses[a].quaternion.clone().invert().multiply(poses[b].quaternion);
			const actual = meshes[a].quaternion.clone().invert().multiply(meshes[b].quaternion);
			assert.ok(designed.angleTo(actual) < 0.03, `${joint.name} must remain bolted`);
		}
		for (const mesh of meshes) assert.ok(mesh.position.toArray().every(Number.isFinite));
		await simulation.reset();
		for (let i = 0; i < meshes.length; i++) {
			assert.ok(meshes[i].position.distanceTo(poses[i].position) < 1e-5, `Reset position ${i}`);
			assert.ok(meshes[i].quaternion.angleTo(poses[i].quaternion) < 1e-5, `Reset rotation ${i}`);
		}
		return { bodies: simulation.bodyCount, joints: simulation.jointNames.length, armAngle, wheelTravel, highestProjection, resetPoses: poses.length };
	} finally {
		simulation.dispose();
		for (const mesh of meshes) {
			mesh.geometry.dispose();
			mesh.material.dispose();
		}
	}
}
