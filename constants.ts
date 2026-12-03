
import { Story } from './types';

export const INITIAL_STORY: Story = {
  id: 'default-adventure',
  name: 'Army Intel Officer (Async Warfare)',
  startNodeId: 'node-1',
  imageStyle: 'clean military images',
  nodes: {
    'node-1': {
      id: 'node-1',
      title: 'The Mission Briefing',
      content: 'You are a seasoned intelligence officer in the midst of an asynchronous warfare operation against a highly motivated enemy guerilla force. You are responsible for the mission\'s success, and you must decide how to proceed.',
      choices: [
        { id: 'c1', text: 'Examine the day\'s SITREPS', targetNodeId: 'node-2' },
        { id: 'c2', text: 'Proceed to day 2', targetNodeId: 'node-3' }
      ]
    },
    'node-2': {
      id: 'node-2',
      title: 'Day 2 SITREPS',
      content: 'The latest SITREPS indicate increased enemy activity in the northern sector. There are reports of weapons caches as well as small arms fire incidents with friendly mounted infantry IVO MGRS123456789.',
      choices: [
        { id: 'c3', text: 'Explore SAF incidents', targetNodeId: 'node-4' },
        { id: 'c4', text: 'Explore Weapons cache reports', targetNodeId: 'node-5' }
      ]
    },
    'node-3': {
      id: 'node-3',
      title: 'Day 2 SITREPS',
      content: 'The latest SITREPS indicate increased enemy activity in the northeast sector. There are reports of weapons caches as well as small arms fire incidents with friendly mounted infantry IVO MGRS123456789.',
      choices: []
    },
    'node-4': {
      id: 'node-4',
      title: 'SAF incidents',
      content: 'The small arms fire incidents have been occurring along a frequently used supply route. The enemy seems to be targeting convoys, and there have been no casualties reported so far, with enemy MAMS employing withering fire from defaladed positions and then fleeing on motorcycles before friendly forces can respond.',
      choices: []
    },
    'node-5': {
      id: 'node-5',
      title: 'Weapons Cache Reports',
      content: 'The weapons cache reports indicate that the enemy has been stockpiling small arms and explosives in a location near the northern sector. The cache is believed to be well-hidden and heavily guarded, making it a high-value target for friendly forces.',
      choices: []
    }
  }
};
