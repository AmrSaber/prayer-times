import { TimingsUnavailableError } from '#lib/errors.ts';
import { cached, getCacheStore } from '#lib/server/cache/index.ts';
import type { Day, Location, MosqueOption, Selection } from '#lib/types/index.ts';
import type {
  City,
  Country,
  IqamahTimings,
  JumahSalahIqamahTiming,
  MasjidSettings,
  Mosque,
  MosqueDetails,
  SalahTiming,
} from '#lib/types/pure.ts';
import type { Provider } from './types';

const BASE_URL = 'https://time.my-masjid.com/api';

export type TimingsModel = {
  masjidDetails: MosqueDetails;
  masjidSettings: MasjidSettings;
  salahTimings: SalahTiming[];
  iqamahTimings: IqamahTimings;
  jumahSalahIqamahTimings: JumahSalahIqamahTiming[];
  lastUpdatedAt: string;
};

/** The default provider: it serves every mosque listed on my-masjid.com. */
export const myMasjid: Provider = {
  name: 'my-masjid.com',
  url: 'https://my-masjid.com',

  matches: () => true,

  async getTimings(selection: Selection, date: string) {
    if (selection.mosque == null) throw new Error('mosque is required');

    const key = `my-masjid::timings::${selection.mosque}`;
    const load = () =>
      get<TimingsModel>(`TimingsInfoScreen/GetMasjidTimings?GuidId=${encodeURIComponent(selection.mosque!)}`);

    let loaded = false;
    let model = await cached(key, () => ((loaded = true), load()));

    try {
      return answer(model, date);
    } catch (err) {
      // A copy from the cache might predate an upstream fix; a copy fetched just now can't be fresher
      if (!(err instanceof TimingsUnavailableError) || loaded) throw err;
    }

    (await getCacheStore()).delete(key);
    model = await cached(key, load);
    return answer(model, date);
  },
};

function answer(model: TimingsModel, date: string) {
  const location = toLocation(model.masjidDetails);

  try {
    return { location, day: toDay(model, date) };
  } catch (err) {
    if (err instanceof TimingsUnavailableError) err.location = location;
    throw err;
  }
}

export function getCountries(): Promise<Country[]> {
  return cached('my-masjid::countries', () => get<Country[]>('Country/GetAllCountries'));
}

export function getCities(countryId: number): Promise<City[]> {
  return cached(`my-masjid::cities::${countryId}`, () =>
    get<City[]>(`City/GetCitiesByCountryId?CountryId=${countryId}`),
  );
}

export function getMosques(countryId: number, cityId: number): Promise<MosqueOption[]> {
  return cached(`my-masjid::mosques::${countryId}::${cityId}`, async () => {
    const mosques = await get<Mosque[]>(`Masjid/SearchMasjidByLocation?CountryId=${countryId}&CityId=${cityId}`);
    return mosques.map((mosque) => ({ id: mosque.guidId, name: mosque.name }));
  });
}

export function toLocation(details: MosqueDetails): Location {
  return {
    title: details.name.split('&').at(0)!.trim(),
    subtitle: `${details.city}, ${details.country}`,
  };
}

/** Pick one day (`YYYY-MM-DD`) out of the year-long my-masjid timetable. */
export function toDay(model: TimingsModel, date: string): Day {
  const [, month, day] = date.split('-').map(Number);

  const timing = model.salahTimings.find((t) => t.day == day && t.month == month);
  if (timing == null) throw new TimingsUnavailableError(date);

  return {
    date,
    fajr: { start: timing.fajr, congregation: timing.iqamah_Fajr },
    sunrise: timing.shouruq,
    zuhr: { start: timing.zuhr, congregation: timing.iqamah_Zuhr },
    asr: { start: timing.asr, congregation: timing.iqamah_Asr },
    maghrib: { start: timing.maghrib, congregation: timing.iqamah_Maghrib },
    isha: { start: timing.isha, congregation: timing.iqamah_Isha },
    jumah: model.masjidSettings.jumahTime,
  };
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${BASE_URL}/${path}`, { headers: { 'Content-Type': 'application/json' } });
  if (!response.ok) throw new Error(`my-masjid ${path} responded ${response.status}`);

  const body = await response.json();
  if (body.model == null) throw new Error(`my-masjid ${path} returned no model`);
  return body.model as T;
}
