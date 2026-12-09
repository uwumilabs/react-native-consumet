import { AnimeParser } from '../../../models';
import { providerClass } from '../../provider-class';
import { createAniPm } from './create-anipm';

export const AniPm = providerClass(AnimeParser, createAniPm);
export type AniPm = InstanceType<typeof AniPm>;
