/**
 * Topic definitions for `admin.createTopics`.
 *
 * With replication factor 3, `min.insync.replicas = 2` plus the producer's default `acks: -1` (all in-sync
 * replicas) means a write is confirmed only when two brokers hold it: one broker can fail without losing a
 * confirmed payment or sale event, and the topic stays writable. With a single broker (development) both are 1.
 * Dead letter topics get one partition: they are low volume and only read for inspection or replay.
 *
 * @param {{ mainTopics: string[], deadLetterTopics: string[], partitions: number, replicationFactor: number }} options
 */
export function kafkaTopicSpecs({ mainTopics, deadLetterTopics, partitions, replicationFactor }) {
  const minInSync = String(Math.max(1, replicationFactor - 1));
  const configEntries = [{ name: 'min.insync.replicas', value: minInSync }];
  return [
    ...mainTopics.map((topic) => ({ topic, numPartitions: partitions, replicationFactor, configEntries })),
    ...deadLetterTopics.map((topic) => ({ topic, numPartitions: 1, replicationFactor, configEntries }))
  ];
}
