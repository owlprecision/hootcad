// Fixture: a script that declares physics — a fixed base and a hinged arm
// with a position motor — plus one geometry that is declared but never
// returned, which collection must warn about and drop.
const { cuboid } = require('@jscad/modeling').primitives
const { translate } = require('@jscad/modeling').transforms
const { body, joint } = require('@codecube/vectis/jscad')

const main = () => {
  const base = body(
    translate([0, 0, 5], cuboid({ size: [20, 20, 10] })),
    { name: 'base', type: 'fixed' }
  )
  const arm = body(
    translate([15, 0, 13], cuboid({ size: [30, 6, 6] })),
    { name: 'arm', collider: 'box', density: 2 }
  )
  // Declared but not returned by main(): collection must not collect it.
  body(cuboid({ size: [2, 2, 2] }), { name: 'ghost' })

  joint({
    name: 'shoulder',
    type: 'revolute',
    bodies: ['base', 'arm'],
    pivot: [0, 0, 13],
    axis: [0, 1, 0],
    motor: { mode: 'position', target: 0.5 }
  })
  // Names a body that was not collected: collection must drop it with a warning.
  joint({
    name: 'dangling',
    type: 'revolute',
    bodies: ['arm', 'ghost'],
    pivot: [30, 0, 13],
    axis: [0, 1, 0]
  })

  return [base, arm]
}

module.exports = { main }
