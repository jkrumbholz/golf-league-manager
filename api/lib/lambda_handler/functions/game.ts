import { Handler } from 'aws-cdk-lib/aws-lambda';
import { handle } from '../util/http';
import { withClient } from '../util/db';
import { requireUser } from '../util/auth';
import { getGame, saveGame } from '../services/pickup';

export const handler: Handler = async (event: any) => handle(event, async (body) => {
  return withClient(async (client) => {
    const user = await requireUser(client, body);
    if (event.httpMethod === 'POST') return getGame(client, user, body);
    return saveGame(client, user, body);
  });
});
