import { reddit } from '@devvit/web/server';

export const createPost = async () => {
  return await reddit.submitCustomPost({
    title: "Zombified 2031 | Today's Camp Run",
  });
};
