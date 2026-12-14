export function managerNameForSeason(managers, name, season) {
  const cutover = managers.historical_name_cutovers?.[name];
  return cutover && Number(season) < cutover.first_season ? cutover.prior_name : name;
}
