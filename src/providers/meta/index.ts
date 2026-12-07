import { AniKoto } from '../anime/anikoto/anikoto';
import { MangaDex } from '../manga/mangadex';
import { NetflixMirror } from '../movies/netflixmirror/netflixmirror';
import Anilist from './anilist';
import Myanimelist from './mal';
import TMDB from './tmdb';

// META's built-in providers, for callers that pass none. react-native-consumet/core imports the
// classes without this file, so its apps carry no provider code of their own.
Anilist.defaultProvider = (customBaseURL) => new AniKoto(customBaseURL);
Anilist.Manga.defaultProvider = () => new MangaDex();
TMDB.defaultProvider = () => new NetflixMirror();

export const META = {
  Anilist,
  /** @deprecated Use `META.Anilist`. See the Myanimelist class for why. */
  Myanimelist,
  TMDB,
};
