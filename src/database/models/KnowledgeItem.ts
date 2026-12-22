import {Model} from '@nozbe/watermelondb';
import {field, readonly, date} from '@nozbe/watermelondb/decorators';

export default class KnowledgeItem extends Model {
  static table = 'knowledge_items';

  @field('model_id') modelId!: string;
  @field('title') title!: string;
  @field('content') content!: string;
  @field('type') type!: 'text' | 'file';
  @field('file_name') fileName?: string;
  @readonly @date('created_at') createdAt!: Date;
  @readonly @date('updated_at') updatedAt!: Date;

  toKnowledgeItem() {
    return {
      id: this.id,
      modelId: this.modelId,
      title: this.title,
      content: this.content,
      type: this.type,
      fileName: this.fileName,
      createdAt: this.createdAt.toISOString(),
      updatedAt: this.updatedAt.toISOString(),
    };
  }
}
