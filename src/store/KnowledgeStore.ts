import {makeAutoObservable, runInAction} from 'mobx';
import {knowledgeRepository} from '../repositories/KnowledgeRepository';
import {KnowledgeItem} from '../database/models';

export interface Knowledge {
  id: string;
  modelId: string;
  title: string;
  content: string;
  type: 'text' | 'file';
  fileName?: string;
  createdAt: string;
  updatedAt: string;
}

class KnowledgeStore {
  knowledgeMap: Map<string, Knowledge[]> = new Map();
  isLoading: boolean = false;

  constructor() {
    makeAutoObservable(this);
  }

  async loadKnowledgeForModel(modelId: string) {
    this.isLoading = true;
    try {
      const items = await knowledgeRepository.getKnowledgeByModelId(modelId);
      runInAction(() => {
        this.knowledgeMap.set(modelId, items.map(i => i.toKnowledgeItem()));
      });
    } catch (error) {
      console.error('[KnowledgeStore] Failed to load knowledge:', error);
    } finally {
      runInAction(() => {
        this.isLoading = false;
      });
    }
  }

  async addKnowledge(data: {
    modelId: string;
    title: string;
    content: string;
    type: 'text' | 'file';
    fileName?: string;
  }) {
    try {
      const newItem = await knowledgeRepository.createKnowledge(data);
      runInAction(() => {
        const existing = this.knowledgeMap.get(data.modelId) || [];
        this.knowledgeMap.set(data.modelId, [...existing, newItem.toKnowledgeItem()]);
      });
    } catch (error) {
      console.error('[KnowledgeStore] Failed to add knowledge:', error);
      throw error;
    }
  }

  async updateKnowledge(modelId: string, id: string, data: {title?: string; content?: string}) {
    try {
      await knowledgeRepository.updateKnowledge(id, data);
      await this.loadKnowledgeForModel(modelId);
    } catch (error) {
      console.error('[KnowledgeStore] Failed to update knowledge:', error);
      throw error;
    }
  }

  async deleteKnowledge(modelId: string, id: string) {
    try {
      await knowledgeRepository.deleteKnowledge(id);
      runInAction(() => {
        const existing = this.knowledgeMap.get(modelId) || [];
        this.knowledgeMap.set(modelId, existing.filter(item => item.id !== id));
      });
    } catch (error) {
      console.error('[KnowledgeStore] Failed to delete knowledge:', error);
      throw error;
    }
  }

  async deleteKnowledgeForModel(modelId: string) {
    try {
      await knowledgeRepository.deleteKnowledgeByModelId(modelId);
      runInAction(() => {
        this.knowledgeMap.delete(modelId);
      });
    } catch (error) {
      console.error('[KnowledgeStore] Failed to delete knowledge for model:', error);
    }
  }

  getKnowledge(modelId: string): Knowledge[] {
    return this.knowledgeMap.get(modelId) || [];
  }
}

export const knowledgeStore = new KnowledgeStore();
