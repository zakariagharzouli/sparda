import { SetMetadata } from '@nestjs/common';

export enum Role {
  owner = 'owner',
  staff = 'staff',
  member = 'member',
}

export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
