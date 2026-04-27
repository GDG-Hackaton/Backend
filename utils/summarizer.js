export function generateQuickSummary(caseData) {
  const parts = [];
  
  if (caseData.person?.name) {
    parts.push(caseData.person.name);
  } else {
    parts.push('Person');
  }
  
  if (caseData.person?.age) {
    parts.push(`age ${caseData.person.age}`);
  }
  
  if (caseData.lastSeen?.address) {
    parts.push(`last seen near ${caseData.lastSeen.address}`);
  }
  
  if (caseData.person?.clothing?.length) {
    parts.push(`wearing ${caseData.person.clothing.slice(0, 2).join(', ')}`);
  }
  
  return parts.join(', ');
}

export function formatCaseTimeline(caseData) {
  const timeline = [
    {
      type: 'reported',
      timestamp: caseData.createdAt,
      description: 'Case reported'
    }
  ];
  
  if (caseData.lastSeen?.timestamp) {
    timeline.push({
      type: 'last_seen',
      timestamp: caseData.lastSeen.timestamp,
      description: `Last seen at ${caseData.lastSeen.address || 'unknown location'}`
    });
  }
  
  if (caseData.sightings) {
    caseData.sightings.forEach((sighting, index) => {
      timeline.push({
        type: 'sighting',
        timestamp: sighting.timestamp,
        description: `Sighting #${index + 1} reported`
      });
    });
  }
  
  return timeline.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
}
