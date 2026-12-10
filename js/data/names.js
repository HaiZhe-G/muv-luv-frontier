// 各国机师姓名池（SPEC §2.3）
// 用法：pilot.name = last + ' ' + first；每个国家 first/last 各 ≥12 组
export const names = {
  US: {
    first: ['Michael', 'John', 'Sarah', 'Emily', 'David', 'James', 'Robert', 'Linda', 'Karen', 'Thomas', 'Daniel', 'Laura', 'William', 'Jessica', 'Charles', 'Nancy'],
    last: ['Smith', 'Johnson', 'Williams', 'Brown', 'Davis', 'Miller', 'Wilson', 'Moore', 'Taylor', 'Anderson', 'Thompson', 'Harris', 'Clark', 'Lewis', 'Walker', 'Young']
  },
  SU: {
    first: ['Ivan', 'Dmitri', 'Alexei', 'Sergei', 'Nikolai', 'Natasha', 'Olga', 'Yuri', 'Vladimir', 'Katya', 'Boris', 'Svetlana', 'Mikhail', 'Anastasia', 'Pavel', 'Lena'],
    last: ['Volkov', 'Ivanov', 'Sokolov', 'Petrov', 'Kuznetsov', 'Popov', 'Smirnov', 'Orlov', 'Novikov', 'Morozov', 'Zaytsev', 'Fedorov', 'Kozlov', 'Lebedev', 'Semenov', 'Grigoriev']
  },
  JP: {
    first: ['健一', '真一', '聡', '美咲', '桜', '涼子', '大輔', '翔太', '純一', '千夏', '雄一', '雪乃', '和也', '遥', '拓海', '麻衣'],
    last: ['佐藤', '鈴木', '高橋', '田中', '渡辺', '伊藤', '山本', '中村', '小林', '加藤', '吉田', '山田', '佐々木', '松本', '井上', '木村']
  },
  EU: {
    first: ['Jean', 'Marie', 'Pierre', 'Hans', 'Klaus', 'Anna', 'Lars', 'Erik', 'Isabella', 'Marco', 'Sofia', 'Lucas', 'Charlotte', 'Matteo', 'Ingrid', 'Henrik'],
    last: ['Dubois', 'Martin', 'Bernard', 'Müller', 'Schmidt', 'Weber', 'Johansson', 'Andersen', 'Rossi', 'Ferrari', 'Novak', 'Dupont', 'Laurent', 'Bianchi', 'Larsen', 'Fischer']
  },
  CN: {
    first: ['建国', '卫东', '志强', '秀英', '明', '丽', '军', '磊', '芳', '涛', '敏', '强', '晓东', '静', '海峰', '红霞'],
    last: ['王', '李', '张', '刘', '陈', '杨', '赵', '黄', '周', '吴', '徐', '孙', '马', '朱', '胡', '郭']
  },
  IL: {
    first: ['David', 'Moshe', 'Yitzhak', 'Sarah', 'Rachel', 'Naomi', 'Ariel', 'Noa', 'Eitan', 'Leah', 'Yonatan', 'Tamar', 'Amir', 'Maya', 'Oren', 'Aviva'],
    last: ['Cohen', 'Levi', 'Mizrahi', 'Peretz', 'Ben-Ami', 'Shapira', 'Goldberg', 'Azoulay', 'Barak', 'Dayan', 'Rosen', 'Stein', 'Halevi', 'Kaplan', 'Friedman', 'Ben-David']
  },
  UN: {
    first: ['Alex', 'Maria', 'Kofi', 'Hiro', 'Elena', 'Ahmed', 'Ingrid', 'Taro', 'Nina', 'Raj', 'Anna', 'Sven', 'Yuki', 'Karim', 'Sofia', 'Andrei'],
    last: ['Andersson', 'Okonkwo', 'Tanaka', 'Rossi', 'Kuznetsov', 'Haddad', 'Meyer', 'Silva', 'Kim', 'Novak', 'Dupont', 'Grant', 'Okafor', 'Yamada', 'Petrov', 'Lindqvist']
  }
};
