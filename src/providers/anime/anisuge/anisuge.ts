import { AnimeParser } from '../../../models';
import { providerClass } from '../../provider-class';
import { createAniSuge } from './create-anisuge';

export const AniSuge = providerClass(AnimeParser, createAniSuge);
export type AniSuge = InstanceType<typeof AniSuge>;
