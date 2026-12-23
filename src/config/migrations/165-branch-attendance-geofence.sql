ALTER TABLE store_branches
  ADD COLUMN geofence_latitude numeric(10,7),
  ADD COLUMN geofence_longitude numeric(10,7),
  ADD COLUMN geofence_radius_meters integer;
ALTER TABLE store_branches ADD CONSTRAINT store_branches_geofence_complete_check CHECK (
  (geofence_latitude IS NULL AND geofence_longitude IS NULL AND geofence_radius_meters IS NULL)
  OR (geofence_latitude BETWEEN -90 AND 90 AND geofence_longitude BETWEEN -180 AND 180
      AND geofence_radius_meters BETWEEN 25 AND 5000)
);
