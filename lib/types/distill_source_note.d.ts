import type { SourceNote } from './source_library.ts';
export declare function distillSourceNoteImpl(api: any, record: {
    id: string;
    title: string;
    content: string;
}): Promise<SourceNote>;
