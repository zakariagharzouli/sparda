import { Injectable } from '@nestjs/common';

@Injectable()
export class ItemsService {
  private readonly rows = new Map<string, string>();

  create(name: string) {
    this.rows.set(name, name);
    return name;
  }

  remove(id: string) {
    this.rows.delete(id);
  }

  rename(name: string) {
    this.rows.set('me', name);
  }
}
