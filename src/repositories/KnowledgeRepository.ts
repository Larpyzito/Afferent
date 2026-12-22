import {Q} from '@nozbe/watermelondb';
import {database} from '../database';
import KnowledgeItem from '../database/models/KnowledgeItem';

class KnowledgeRepository {
  async getKnowledgeByModelId(modelId: string) {
    return await database.collections
      .get<KnowledgeItem>('knowledge_items')
      .query(Q.where('model_id', modelId))
      .fetch();
  }

  async createKnowledge(data: {
    modelId: string;
    title: string;
    content: string;
    type: 'text' | 'file';
    fileName?: string;
  }) {
    return await database.write(async () => {
      return await database.collections
        .get<KnowledgeItem>('knowledge_items')
        .create((record: KnowledgeItem) => {
          record.modelId = data.modelId;
          record.title = data.title;
          record.content = data.content;
          record.type = data.type;
          record.fileName = data.fileName;
        });
    });
  }

  async updateKnowledge(id: string, data: {title?: string; content?: string}) {
    return await database.write(async () => {
      const record = await database.collections
        .get<KnowledgeItem>('knowledge_items')
        .find(id);
      return await record.update((r: KnowledgeItem) => {
        if (data.title !== undefined) r.title = data.title;
        if (data.content !== undefined) r.content = data.content;
      });
    });
  }

  async deleteKnowledge(id: string) {
    return await database.write(async () => {
      const record = await database.collections
        .get<KnowledgeItem>('knowledge_items')
        .find(id);
      return await record.destroyPermanently();
    });
  }

  async deleteKnowledgeByModelId(modelId: string) {
    const records = await this.getKnowledgeByModelId(modelId);
    return await database.write(async () => {
      for (const record of records) {
        await record.destroyPermanently();
      }
    });
  }
}

export const knowledgeRepository = new KnowledgeRepository();
