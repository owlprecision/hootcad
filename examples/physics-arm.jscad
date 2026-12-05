// A tabletop arm with two motors, declared in the script.
//
// The base is fixed. The arm beam hinges on the base at the shoulder and a
// position motor lifts it to the armLift parameter's angle and holds it
// there. A wheel at the beam's end spins on a velocity motor. Physics is
// declared with require('@codecube/vectis/jscad'); the declarations are
// preview state only — the model, its parameters, and its exports are the
// three solids below, exactly as if the declarations were not there.
const { cuboid, cylinder } = require('@jscad/modeling').primitives
const { translate, rotateX } = require('@jscad/modeling').transforms
const { colorize } = require('@jscad/modeling').colors
const { body, joint } = require('@codecube/vectis/jscad')

const getParameterDefinitions = () => [
  {
    name: 'armLift',
    type: 'slider',
    initial: -0.6,
    min: -1.2,
    max: 0.4,
    step: 0.05,
    caption: 'Arm motor target (radians; negative raises the arm)'
  }
]

const main = (params) => {
  const lift = typeof params.armLift === 'number' ? params.armLift : -0.6

  // body() returns the geometry it is given, so declare around the final
  // geometry — here, after colorizing — and return what body() returned.
  // The fixed base: a 20 x 20 block, 10 tall, resting on z = 0.
  const base = body(
    colorize([0.45, 0.5, 0.55], translate([0, 0, 5], cuboid({ size: [20, 20, 10] }))),
    { name: 'base', type: 'fixed', collider: 'box' }
  )

  // The arm beam: 30 long, hinged at its left end at the top of the base.
  const arm = body(
    colorize([0.85, 0.45, 0.25], translate([15, 0, 13], cuboid({ size: [30, 6, 6] }))),
    { name: 'arm', collider: 'box' }
  )

  // The wheel just past the beam's end, its axle along Y. (It clears the
  // beam: joint-connected bodies still collide in the physics engine, so a
  // wheel overlapping the beam would push against it.)
  const wheel = body(
    colorize([0.25, 0.55, 0.75], translate([36, 0, 13], rotateX(Math.PI / 2, cylinder({ height: 4, radius: 5, segments: 32 })))),
    { name: 'wheel', collider: 'hull' }
  )

  joint({
    name: 'shoulder',
    type: 'revolute',
    bodies: ['base', 'arm'],
    pivot: [0, 0, 13],
    axis: [0, 1, 0],
    motor: { mode: 'position', target: lift }
  })

  joint({
    name: 'axle',
    type: 'revolute',
    bodies: ['arm', 'wheel'],
    pivot: [36, 0, 13],
    axis: [0, 1, 0],
    motor: { mode: 'velocity', target: 2 }
  })

  return [base, arm, wheel]
}

module.exports = { main, getParameterDefinitions }
