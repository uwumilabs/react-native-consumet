import { AnimeParser } from '../../../models';
import { providerClass } from '../../provider-class';
import { createKaa } from './create-kaa';

export const Kaa = providerClass(AnimeParser, createKaa);
export type Kaa = InstanceType<typeof Kaa>;
