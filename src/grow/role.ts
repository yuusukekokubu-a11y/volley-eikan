import type { Player, Role } from '../sim/types';

/** 一番適性の高い位置 */
export const bestRole = (p: Player): Role => (Object.entries(p.aptitude) as [Role, number][]).sort((a, b) => b[1] - a[1])[0][0];
