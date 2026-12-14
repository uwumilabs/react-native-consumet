import { MOVIES } from '../../src/providers';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from '../unit/helpers/media-contract';

jest.setTimeout(120000);

const multimovies = new MOVIES.MultiMovies();
const SERIES = 'series/jujutsu-kaisen-5069';
const EPISODE = `${SERIES}/season/1/episode/1`;

test('search finds the series', async () => {
  const data = await multimovies.search('jujutsu kaisen');

  expectMediaSearch(data);
  expect(data.results.map((result) => result.id)).toContain(SERIES);
});

test('fetchMediaInfo returns the series with genres, trailer and every season', async () => {
  const info = await multimovies.fetchMediaInfo(SERIES);

  expectMediaInfo(info);
  expect(info.genres!.length).toBeGreaterThan(0);
  expect(info.trailer?.url).toMatch(/^https:\/\//);
  expect(new Set(info.episodes!.map((episode) => episode.season)).size).toBeGreaterThan(1);
});

test('servers and sources play an episode', async () => {
  expectServers(await multimovies.fetchEpisodeServers(EPISODE));
  expectSources(await multimovies.fetchEpisodeSources(EPISODE));
});

test('fetchPopular returns titles that fetchMediaInfo can open', async () => {
  const data = await multimovies.fetchPopular();

  expectMediaSearch(data);
  expect(data.results.filter((result) => !/^(movie|series)\//.test(result.id))).toEqual([]);
});
