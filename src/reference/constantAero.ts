/** A table with no aerodynamic forces, for contact checks that should not depend on drag. */
import { AeroTable } from '../physics/aero';

export function constantAero(cd = 0): AeroTable {
  const re = [1e4, 1e6];
  const s = [0, 2];
  const grid = (v: number) => re.map(() => s.map(() => v));
  const prov = () => re.map(() => s.map(() => 'modelled' as const));
  return new AeroTable({
    id: 'none',
    name: 'No air',
    description: 'contact checks',
    version: 1,
    re,
    s,
    cd: grid(cd),
    cl: grid(0),
    cm: grid(0),
    provenance: { cd: prov(), cl: prov(), cm: prov() },
    knuckle: { re, amplitude: [0, 0], frequency: [1, 1], fadeS: 0.04 },
    topSpeed: 38.9,
    anchors: [],
    references: {},
    generator: 'constantAero',
  });
}
