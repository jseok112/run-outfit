export const HOURLY=['temperature_2m','apparent_temperature','relative_humidity_2m','dew_point_2m','wind_speed_10m','wind_gusts_10m','precipitation_probability','precipitation','cloud_cover','uv_index','shortwave_radiation','is_day','weather_code'];
export function forecastURL(place) {
  const params=new URLSearchParams({latitude:place.latitude.toFixed(3),longitude:place.longitude.toFixed(3),hourly:HOURLY.join(','),temperature_unit:'fahrenheit',wind_speed_unit:'mph',precipitation_unit:'inch',timezone:'auto',timeformat:'unixtime',forecast_days:'7'});
  return `https://api.open-meteo.com/v1/forecast?${params}`;
}
export const locationSearchURL=query=>`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({name:query,count:'6',language:'en',format:'json'})}`;
