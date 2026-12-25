// Works the baby's shape out away from the screen, so nothing she touches has to wait for it.
import { cord, pose, skin } from './baby.js';

self.onmessage = ({ data: { week, detail } }) => {
  const { S, J } = pose(week), body = skin(S, detail), tie = cord(J, week);
  self.postMessage({ week, body, cord: tie }, [body, tie].flatMap((m) => [m.V.buffer, m.n.buffer, m.ao.buffer, m.I.buffer]));
};
