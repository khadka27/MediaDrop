import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  getInfo() {
    return {
      name: 'MediaDrop API',
      description: 'All-in-one social media video downloader backend',
      status: 'ok',
    };
  }
}
