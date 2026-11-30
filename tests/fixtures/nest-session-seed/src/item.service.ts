// One provider method — and one table — per call shape, so no two routes share an
// effect node and each origin can be read in isolation.
import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';

@Injectable()
export class ItemService {
  constructor(private readonly prismaService: PrismaService) {}

  positionalSession(userId: string) {
    return this.prismaService.a1.findMany({ where: { id: userId } });
  }
  objectSession({ userId, label }: { userId: string; label: string }) {
    return this.prismaService.a2.findMany({ where: { id: userId, label } });
  }
  positionalInjected(userId: string) {
    return this.prismaService.a3.findMany({ where: { id: userId } });
  }
  objectInjected({ userId, label }: { userId: string; label: string }) {
    return this.prismaService.a4.findMany({ where: { id: userId, label } });
  }
  // the pattern RENAMES the key and gives it a default: `owner` is the local
  objectRenamed({ userId: owner = 'nobody' }: { userId?: string }) {
    return this.prismaService.a5.findMany({ where: { id: owner } });
  }
  positionalClient(id: string) {
    return this.prismaService.a6.findMany({ where: { id } });
  }
  objectClient({ userId }: { userId: string }) {
    return this.prismaService.a7.findMany({ where: { id: userId } });
  }

  // --- nothing may cross below this line -------------------------------------
  // the parameter is taken WHOLE: no pattern names which key feeds the filter
  wholeObject(args: { userId: string }) {
    return this.prismaService.n1.findMany({ where: { id: args.userId } });
  }
  // the call site SPREADS: a later spread can override the key
  objectSpread({ userId }: { userId: string }) {
    return this.prismaService.n2.findMany({ where: { id: userId } });
  }
  // the callee REBINDS the local before using it
  objectRebound({ userId }: { userId: string }) {
    userId = 'constant';
    return this.prismaService.n3.findMany({ where: { id: userId } });
  }
  // the key the pattern reads is NOT the key the session value was given
  objectOtherKey({ userId }: { userId: string; actorId?: string }) {
    return this.prismaService.n4.findMany({ where: { id: userId } });
  }
  // a custom parameter decorator: what it returns is not read (a later slice)
  customDecorator(userId: string) {
    return this.prismaService.n5.findMany({ where: { id: userId } });
  }
}
