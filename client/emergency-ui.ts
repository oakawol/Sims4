import type { Actor, Incident, WorldState } from '../shared/types';

export function medicalJourney(state: WorldState, actor: Actor): Incident | undefined {
  return state.incidents.find(incident => incident.kind === 'injury' && incident.actorId === actor.id
    && !['treated', 'resolved'].includes(incident.status)
    && (incident.id === actor.medicalIncidentId || incident.hospitalTransport));
}

export function medicalJourneyStatus(incident: Incident): string {
  switch (incident.status) {
    case 'reported': return 'Waiting for an ambulance crew';
    case 'dispatching': return 'The medic is collecting the ambulance';
    case 'responding': return 'Your ambulance is on the way';
    case 'firstaid': return incident.hospitalTransport ? 'The medic is preparing you for hospital transport' : 'The medic is providing first aid';
    case 'arrived': case 'loading': return 'The medic is preparing you for hospital transport';
    case 'returning': return 'The medic is carrying you to the ambulance';
    case 'transporting': return 'You are riding in the ambulance to the hospital';
    case 'escorting': return 'The medic is bringing you inside for treatment';
    default: return 'Medical assistance is in progress';
  }
}
