import { AeroTable, type AeroTableFile } from '../src/physics/aero';

/** A table with constant coefficients, for checks against analytic and published models. */
export function constantTable(cd: number, cl = 0, cm = 0, knuckle = 0): AeroTable {
  const re = [1e4, 1e6];
  const s = [0, 2];
  const grid = (v: number) => re.map(() => s.map(() => v));
  const prov = () => re.map(() => s.map(() => 'modelled' as const));
  const file: AeroTableFile = {
    id: 'const',
    name: 'Constant',
    description: 'test',
    version: 1,
    re,
    s,
    cd: grid(cd),
    cl: grid(cl),
    cm: grid(cm),
    provenance: { cd: prov(), cl: prov(), cm: prov() },
    knuckle: { re, amplitude: [knuckle, knuckle], frequency: [1, 1], fadeS: 0.04 },
    topSpeed: 38.9,
    anchors: [],
    references: {},
    generator: 'test',
  };
  return new AeroTable(file);
}
